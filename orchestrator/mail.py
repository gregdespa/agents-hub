"""Comptes mail et agenda branchés directement, autant que l'on veut : Google (passerelle Apps Script, une par
compte) et Outlook (Microsoft Graph, connexion par code d'appareil).

Règles, identiques pour tous les comptes : lecture libre, brouillon direct, envoi et création ou modification
d'événement soumis à la validation de Grégoire (outils `gated`), aucune suppression (aucun outil ne le permet).
"""

import asyncio
import json
import secrets
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx

from .store import Store
from .tools.base import Tool, ToolOutput, clip

SCRIPT_TEMPLATE = Path(__file__).with_name("google_apps_script.gs")
MS_AUTHORITY = "https://login.microsoftonline.com/common/oauth2/v2.0"
GRAPH = "https://graph.microsoft.com/v1.0"
MS_SCOPES = "offline_access User.Read Mail.ReadWrite Mail.Send Calendars.ReadWrite"
TZ = "Europe/Paris"


class MailError(Exception):
    pass


def google_script(token: str) -> str:
    return SCRIPT_TEMPLATE.read_text(encoding="utf-8").replace("__TOKEN__", token)


def new_token() -> str:
    return secrets.token_urlsafe(32)


# Google : passerelle Apps Script


class GoogleAccount:
    def __init__(self, url: str, token: str, client: httpx.AsyncClient | None = None):
        self.url, self.token, self._client = url, token, client

    async def call(self, action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        owned = self._client is None
        client = self._client or httpx.AsyncClient(timeout=60, follow_redirects=True)
        try:
            # Apps Script répond par une redirection vers googleusercontent.com : on la suit.
            res = await client.post(
                self.url, json={"token": self.token, "action": action, "params": params or {}}
            )
        except httpx.HTTPError as e:
            raise MailError(f"passerelle Google injoignable ({type(e).__name__})") from e
        finally:
            if owned:
                await client.aclose()
        try:
            data = res.json()
        except ValueError as e:
            raise MailError(f"réponse inattendue de la passerelle Google ({res.status_code})") from e
        if not data.get("ok"):
            raise MailError(f"passerelle Google : {data.get('error', 'erreur')}")
        return data

    async def search(self, query: str, limit: int) -> list[dict[str, Any]]:
        return (await self.call("search", {"query": query or "in:inbox", "limit": limit}))["items"]

    async def read(self, msg_id: str) -> dict[str, Any]:
        return (await self.call("read", {"id": msg_id}))["item"]

    async def draft(self, p: dict[str, Any]) -> str:
        return (await self.call("draft", p))["id"]

    async def send(self, p: dict[str, Any]) -> str:
        return (await self.call("send", p))["id"]

    async def cal_list(self, start: str, end: str) -> list[dict[str, Any]]:
        return (await self.call("cal_list", {"from": start, "to": end}))["items"]

    async def cal_create(self, p: dict[str, Any]) -> str:
        return (await self.call("cal_create", p))["id"]

    async def cal_update(self, p: dict[str, Any]) -> str:
        return (await self.call("cal_update", p))["id"]


# Outlook : Microsoft Graph


class OutlookAccount:
    def __init__(
        self,
        client_id: str,
        refresh_token: str,
        save_refresh: Any = None,
        client: httpx.AsyncClient | None = None,
    ):
        self.client_id, self.refresh_token = client_id, refresh_token
        self._save, self._client = save_refresh, client
        self._access, self._expires = "", 0.0

    async def _http(self) -> tuple[httpx.AsyncClient, bool]:
        return (self._client, False) if self._client else (httpx.AsyncClient(timeout=60), True)

    async def _token(self) -> str:
        if self._access and time.time() < self._expires - 60:
            return self._access
        client, owned = await self._http()
        try:
            res = await client.post(
                f"{MS_AUTHORITY}/token",
                data={
                    "client_id": self.client_id,
                    "grant_type": "refresh_token",
                    "refresh_token": self.refresh_token,
                    "scope": MS_SCOPES,
                },
            )
        finally:
            if owned:
                await client.aclose()
        data = res.json()
        if "access_token" not in data:
            raise MailError(
                f"connexion Outlook expirée : reconnecte le compte ({data.get('error', res.status_code)})"
            )
        self._access, self._expires = data["access_token"], time.time() + int(data.get("expires_in", 3600))
        if data.get("refresh_token") and data["refresh_token"] != self.refresh_token:
            self.refresh_token = data["refresh_token"]
            if self._save:
                await self._save(self.refresh_token)
        return self._access

    async def _req(self, method: str, path: str, **kw: Any) -> Any:
        headers = {"Authorization": f"Bearer {await self._token()}", "Prefer": f'outlook.timezone="{TZ}"'}
        headers |= kw.pop("headers", {})
        client, owned = await self._http()
        try:
            res = await client.request(method, f"{GRAPH}{path}", headers=headers, **kw)
        except httpx.HTTPError as e:
            raise MailError(f"Microsoft Graph injoignable ({type(e).__name__})") from e
        finally:
            if owned:
                await client.aclose()
        if res.status_code >= 400:
            raise MailError(f"Outlook {res.status_code} : {res.text[:200]}")
        return res.json() if res.content else {}

    @staticmethod
    def _summary(m: dict[str, Any]) -> dict[str, Any]:
        sender = (m.get("from") or {}).get("emailAddress") or {}
        return {
            "id": m["id"],
            "from": f"{sender.get('name', '')} <{sender.get('address', '')}>",
            "subject": m.get("subject"),
            "date": m.get("receivedDateTime"),
            "unread": not m.get("isRead", True),
            "snippet": (m.get("bodyPreview") or "")[:300],
        }

    async def search(self, query: str, limit: int) -> list[dict[str, Any]]:
        sel = "id,subject,from,receivedDateTime,bodyPreview,isRead"
        if query:
            data = await self._req(
                "GET", "/me/messages", params={"$search": f'"{query}"', "$top": limit, "$select": sel}
            )
        else:
            data = await self._req(
                "GET",
                "/me/mailFolders/inbox/messages",
                params={"$top": limit, "$select": sel, "$orderby": "receivedDateTime desc"},
            )
        return [self._summary(m) for m in data.get("value", [])]

    async def read(self, msg_id: str) -> dict[str, Any]:
        m = await self._req(
            "GET",
            f"/me/messages/{msg_id}",
            params={"$select": "id,subject,from,toRecipients,receivedDateTime,body,bodyPreview,isRead"},
            headers={"Prefer": 'outlook.body-content-type="text"'},
        )
        out = self._summary(m)
        out["to"] = ", ".join(r["emailAddress"]["address"] for r in m.get("toRecipients", []))
        out["body"] = ((m.get("body") or {}).get("content") or "")[:20000]
        return out

    @staticmethod
    def _message(p: dict[str, Any]) -> dict[str, Any]:
        to = [x.strip() for x in str(p.get("to", "")).split(",") if x.strip()]
        return {
            "subject": p.get("subject", ""),
            "body": {"contentType": "Text", "content": p.get("body", "")},
            "toRecipients": [{"emailAddress": {"address": a}} for a in to],
        }

    async def draft(self, p: dict[str, Any]) -> str:
        if p.get("reply_to_id"):
            d = await self._req(
                "POST", f"/me/messages/{p['reply_to_id']}/createReply", json={"comment": p.get("body", "")}
            )
            return d.get("id", "")
        return (await self._req("POST", "/me/messages", json=self._message(p))).get("id", "")

    async def send(self, p: dict[str, Any]) -> str:
        if p.get("reply_to_id"):
            await self._req(
                "POST", f"/me/messages/{p['reply_to_id']}/reply", json={"comment": p.get("body", "")}
            )
            return p["reply_to_id"]
        await self._req("POST", "/me/sendMail", json={"message": self._message(p), "saveToSentItems": True})
        return "envoyé"

    async def cal_list(self, start: str, end: str) -> list[dict[str, Any]]:
        data = await self._req(
            "GET",
            "/me/calendarView",
            params={
                "startDateTime": start,
                "endDateTime": end,
                "$select": "id,subject,start,end,location,isAllDay",
                "$top": 100,
                "$orderby": "start/dateTime",
            },
        )
        return [
            {
                "id": e["id"],
                "title": e.get("subject"),
                "start": e["start"]["dateTime"],
                "end": e["end"]["dateTime"],
                "all_day": e.get("isAllDay", False),
                "location": (e.get("location") or {}).get("displayName", ""),
            }
            for e in data.get("value", [])
        ]

    @staticmethod
    def _event(p: dict[str, Any]) -> dict[str, Any]:
        ev: dict[str, Any] = {}
        if p.get("title"):
            ev["subject"] = p["title"]
        if p.get("start"):
            ev["start"] = {"dateTime": p["start"], "timeZone": TZ}
        if p.get("end"):
            ev["end"] = {"dateTime": p["end"], "timeZone": TZ}
        if p.get("location") is not None:
            ev["location"] = {"displayName": p["location"]}
        if p.get("description") is not None:
            ev["body"] = {"contentType": "Text", "content": p["description"]}
        if p.get("attendees"):
            ev["attendees"] = [{"emailAddress": {"address": a}, "type": "required"} for a in p["attendees"]]
        return ev

    async def cal_create(self, p: dict[str, Any]) -> str:
        return (await self._req("POST", "/me/events", json=self._event(p))).get("id", "")

    async def cal_update(self, p: dict[str, Any]) -> str:
        return (await self._req("PATCH", f"/me/events/{p['event_id']}", json=self._event(p))).get(
            "id", p["event_id"]
        )


async def outlook_device_start(client_id: str, client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    owned = client is None
    client = client or httpx.AsyncClient(timeout=30)
    try:
        res = await client.post(
            f"{MS_AUTHORITY}/devicecode", data={"client_id": client_id, "scope": MS_SCOPES}
        )
    finally:
        if owned:
            await client.aclose()
    data = res.json()
    if "device_code" not in data:
        raise MailError(
            f"Microsoft refuse la connexion : {data.get('error_description') or data.get('error')}"
        )
    return data


async def outlook_device_poll(
    client_id: str, device_code: str, client: httpx.AsyncClient | None = None
) -> dict[str, Any] | None:
    """Un essai : jetons si la connexion est faite, None si elle est encore en attente."""
    owned = client is None
    client = client or httpx.AsyncClient(timeout=30)
    try:
        res = await client.post(
            f"{MS_AUTHORITY}/token",
            data={
                "client_id": client_id,
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                "device_code": device_code,
            },
        )
    finally:
        if owned:
            await client.aclose()
    data = res.json()
    if "access_token" in data:
        return data
    if data.get("error") in ("authorization_pending", "slow_down"):
        return None
    raise MailError(data.get("error_description") or data.get("error") or "connexion refusée")


# Gestion des comptes


@dataclass
class Account:
    id: str
    kind: str  # google | outlook
    label: str
    email: str
    client: Any = field(repr=False)


class MailHub:
    def __init__(self, store: Store, env: dict[str, str]):
        self.store, self.env = store, env
        self.accounts: dict[str, Account] = {}
        self.pending: dict[str, dict[str, Any]] = {}  # connexions Outlook en cours

    async def refresh(self) -> None:
        self.accounts = {}
        for row in await self.store.mail_accounts():
            cfg = json.loads(row["config"])
            if row["kind"] == "google":
                client: Any = GoogleAccount(cfg["url"], cfg["token"])
            else:
                aid = row["id"]

                async def save(rt: str, _aid: str = aid, _cfg: dict = cfg) -> None:
                    await self.store.update_mail_account(_aid, json.dumps({**_cfg, "refresh_token": rt}))

                client = OutlookAccount(self.env.get("OUTLOOK_CLIENT_ID", ""), cfg["refresh_token"], save)
            self.accounts[row["id"]] = Account(row["id"], row["kind"], row["label"], row["email"], client)

    def public(self) -> list[dict[str, Any]]:
        return [
            {"id": a.id, "kind": a.kind, "label": a.label, "email": a.email} for a in self.accounts.values()
        ]

    def resolve(self, ref: str | None) -> list[Account]:
        if not ref:
            return list(self.accounts.values())
        r = ref.strip().lower()
        found = [a for a in self.accounts.values() if r in (a.id.lower(), a.label.lower(), a.email.lower())]
        if not found:
            raise MailError(
                f"compte inconnu : {ref} (comptes : {', '.join(a.label for a in self.accounts.values())})"
            )
        return found

    def one(self, ref: str | None) -> Account:
        if not ref and len(self.accounts) == 1:
            return next(iter(self.accounts.values()))
        if not ref:
            raise MailError("précise le compte (paramètre account)")
        return self.resolve(ref)[0]

    async def add_google(self, label: str, url: str, token: str) -> dict[str, Any]:
        if not url.startswith("https://script.google.com/"):
            raise MailError(
                "l'URL doit être celle de l'application Web Apps Script (https://script.google.com/…/exec)"
            )
        ping = await GoogleAccount(url, token).call("ping")
        email = ping.get("email") or label
        aid = await self.store.add_mail_account(
            "google", label or email, email, json.dumps({"url": url, "token": token})
        )
        await self.refresh()
        return {"id": aid, "email": email}

    async def outlook_start(self, label: str) -> dict[str, Any]:
        cid = self.env.get("OUTLOOK_CLIENT_ID", "")
        if not cid:
            raise MailError("renseigne d'abord l'identifiant de l'app Microsoft (carte Outlook)")
        data = await outlook_device_start(cid)
        pid = secrets.token_hex(6)
        self.pending[pid] = {
            "label": label,
            "status": "pending",
            "device_code": data["device_code"],
            "interval": int(data.get("interval", 5)),
            "expires": time.time() + int(data.get("expires_in", 900)),
        }
        asyncio.get_running_loop().create_task(self._outlook_wait(pid, cid))
        return {
            "id": pid,
            "user_code": data["user_code"],
            "verification_uri": data["verification_uri"],
            "expires_in": int(data.get("expires_in", 900)),
        }

    async def _outlook_wait(self, pid: str, cid: str) -> None:
        p = self.pending[pid]
        try:
            while time.time() < p["expires"]:
                await asyncio.sleep(p["interval"])
                tokens = await outlook_device_poll(cid, p["device_code"])
                if tokens:
                    account = OutlookAccount(cid, tokens["refresh_token"])
                    account._access, account._expires = tokens["access_token"], time.time() + 3000
                    me = await account._req("GET", "/me", params={"$select": "mail,userPrincipalName"})
                    email = me.get("mail") or me.get("userPrincipalName") or ""
                    await self.store.add_mail_account(
                        "outlook",
                        p["label"] or email,
                        email,
                        json.dumps({"refresh_token": account.refresh_token}),
                    )
                    await self.refresh()
                    p.update(status="done", email=email)
                    return
            p.update(status="expired")
        except MailError as e:
            p.update(status="error", error=str(e))
        finally:
            p.pop("device_code", None)

    async def remove(self, aid: str) -> bool:
        ok = await self.store.delete_mail_account(aid)
        await self.refresh()
        return ok


# Outils des agents (source « mail »)

ACCOUNT = {"type": "string", "description": "Compte : libellé, adresse ou identifiant (voir mail_accounts)."}
SEND_PROPS = {
    "account": ACCOUNT,
    "to": {
        "type": "string",
        "description": "Destinataires, séparés par des virgules (inutile pour une réponse).",
    },
    "subject": {"type": "string"},
    "body": {"type": "string", "description": "Texte du message, en clair."},
    "reply_to_id": {"type": "string", "description": "Identifiant du message auquel répondre (facultatif)."},
}
EVENT_PROPS = {
    "account": ACCOUNT,
    "title": {"type": "string"},
    "start": {"type": "string", "description": "Début ISO 8601, heure de Paris (2026-12-10T14:00:00)."},
    "end": {"type": "string", "description": "Fin ISO 8601, heure de Paris."},
    "location": {"type": "string"},
    "description": {"type": "string"},
    "attendees": {"type": "array", "items": {"type": "string"}, "description": "Adresses des invités."},
}


def mail_tools(hub: MailHub) -> list[Tool]:
    def wrap(fn):
        async def call(args: dict[str, Any]) -> ToolOutput:
            try:
                return ToolOutput(clip(json.dumps(await fn(args), ensure_ascii=False, default=str)))
            except MailError as e:
                return ToolOutput(str(e), True)

        return call

    async def search(a: dict[str, Any]) -> Any:
        out = []
        for acc in hub.resolve(a.get("account")):
            try:
                items = await acc.client.search(a.get("query", ""), int(a.get("limit", 10)))
                out.append({"account": acc.label, "messages": items})
            except MailError as e:
                out.append({"account": acc.label, "error": str(e)})
        return out

    async def read(a: dict[str, Any]) -> Any:
        return await hub.one(a.get("account")).client.read(a["id"])

    async def draft(a: dict[str, Any]) -> Any:
        acc = hub.one(a.get("account"))
        return {"account": acc.label, "draft_id": await acc.client.draft(a)}

    async def send(a: dict[str, Any]) -> Any:
        acc = hub.one(a.get("account"))
        return {"account": acc.label, "sent": await acc.client.send(a)}

    async def cal_list(a: dict[str, Any]) -> Any:
        out = []
        for acc in hub.resolve(a.get("account")):
            try:
                out.append({"account": acc.label, "events": await acc.client.cal_list(a["start"], a["end"])})
            except MailError as e:
                out.append({"account": acc.label, "error": str(e)})
        return out

    async def cal_create(a: dict[str, Any]) -> Any:
        acc = hub.one(a.get("account"))
        return {"account": acc.label, "event_id": await acc.client.cal_create(a)}

    async def cal_update(a: dict[str, Any]) -> Any:
        acc = hub.one(a.get("account"))
        return {"account": acc.label, "event_id": await acc.client.cal_update(a)}

    async def accounts(_: dict[str, Any]) -> Any:
        return hub.public()

    def tool(
        name: str, desc: str, props: dict[str, Any], required: list[str], fn, gated: bool = False
    ) -> Tool:
        return Tool(
            name=f"mail_{name}" if not name.startswith("calendar") else name,
            source="mail",
            remote_name=name,
            description=desc,
            parameters={
                "type": "object",
                "properties": props,
                "required": required,
                "additionalProperties": False,
            },
            call=wrap(fn),
            gated=gated,
        )

    period = {
        "start": {"type": "string", "description": "Début ISO 8601"},
        "end": {"type": "string", "description": "Fin ISO 8601"},
    }
    return [
        tool(
            "accounts",
            "Liste les comptes mail et agenda connectés (libellé, adresse, type).",
            {},
            [],
            accounts,
        ),
        tool(
            "search",
            "Cherche des mails (syntaxe Gmail pour Google, mots-clés pour Outlook ; vide = boîte de réception). "
            "Sans compte : cherche dans tous les comptes.",
            {
                "account": ACCOUNT,
                "query": {"type": "string"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 25},
            },
            [],
            search,
        ),
        tool(
            "read",
            "Lit un mail en entier.",
            {"account": ACCOUNT, "id": {"type": "string"}},
            ["account", "id"],
            read,
        ),
        tool("draft", "Crée un brouillon (rien n'est envoyé).", SEND_PROPS, ["body"], draft),
        tool("send", "Envoie un mail ou une réponse.", SEND_PROPS, ["body"], send, gated=True),
        tool(
            "calendar_list",
            "Liste les événements d'une période. Sans compte : tous les agendas.",
            {"account": ACCOUNT, **period},
            ["start", "end"],
            cal_list,
        ),
        tool(
            "calendar_create",
            "Crée un événement.",
            EVENT_PROPS,
            ["title", "start", "end"],
            cal_create,
            gated=True,
        ),
        tool(
            "calendar_update",
            "Modifie un événement (titre, horaires, lieu, description).",
            {**EVENT_PROPS, "event_id": {"type": "string"}},
            ["event_id"],
            cal_update,
            gated=True,
        ),
    ]
