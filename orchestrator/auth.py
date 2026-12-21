"""Accès à l'API : token Bearer (scripts) ou session Cloudflare Access (web app).

Derrière le tunnel, Cloudflare Access ajoute l'en-tête Cf-Access-Jwt-Assertion, vérifié ici (signature, audience,
émetteur) : un appel qui contournerait le tunnel n'a pas ce jeton valide.
"""

import hmac
import time

import httpx
import jwt
from fastapi import HTTPException, Request

from .config import Settings


class CloudflareAccess:
    def __init__(self, team_domain: str, aud: str):
        self.issuer = f"https://{team_domain.removeprefix('https://').rstrip('/')}"
        self.aud = aud
        self._keys: dict[str, object] = {}
        self._fetched = 0.0

    async def _jwks(self) -> dict[str, object]:
        if not self._keys or time.monotonic() - self._fetched > 3600:
            async with httpx.AsyncClient(timeout=10) as c:
                data = (await c.get(f"{self.issuer}/cdn-cgi/access/certs")).raise_for_status().json()
            self._keys = {k["kid"]: jwt.algorithms.RSAAlgorithm.from_jwk(k) for k in data["keys"]}
            self._fetched = time.monotonic()
        return self._keys

    async def verify(self, token: str) -> dict:
        kid = jwt.get_unverified_header(token).get("kid")
        keys = await self._jwks()
        if kid not in keys:
            self._fetched = 0  # rotation des clés : on recharge une fois
            keys = await self._jwks()
        return jwt.decode(token, keys[kid], algorithms=["RS256"], audience=self.aud, issuer=self.issuer)


class Auth:
    def __init__(self, s: Settings):
        self.token = s.orchestrator_token
        self.cf = (
            CloudflareAccess(s.cf_access_team_domain, s.cf_access_aud)
            if s.cf_access_team_domain and s.cf_access_aud
            else None
        )

    async def __call__(self, request: Request) -> str:
        header = request.headers.get("authorization", "")
        if self.token and header.lower().startswith("bearer "):
            if hmac.compare_digest(header[7:].strip().encode(), self.token.encode()):
                return "token"
            raise HTTPException(401, "token invalide")
        cf_jwt = request.headers.get("cf-access-jwt-assertion") or request.cookies.get("CF_Authorization")
        if self.cf and cf_jwt:
            try:
                claims = await self.cf.verify(cf_jwt)
            except Exception as e:  # noqa: BLE001
                raise HTTPException(401, "session Cloudflare Access invalide") from e
            return claims.get("email", "cloudflare")
        if not self.token and not self.cf:
            raise HTTPException(503, "accès non configuré : ORCHESTRATOR_TOKEN ou CF_ACCESS_* requis")
        raise HTTPException(401, "authentification requise")
