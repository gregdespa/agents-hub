"""API FastAPI de l'orchestrateur et web app (fichiers de web/static).

uv run uvicorn orchestrator.api:create_app --factory --host 0.0.0.0 --port 8000
"""

import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .auth import Auth
from .config import Settings, get_settings
from .extension import build_router as extension_router
from .llm.base import LLMError
from .media import MAX_AUDIO_BYTES, MAX_PDF_BYTES
from .scheduler import build_scheduler
from .service import Orchestrator

STATIC = Path(__file__).resolve().parent.parent / "web" / "static"
log = logging.getLogger(__name__)


class ImageIn(BaseModel):
    media_type: Literal["image/jpeg", "image/png", "image/webp", "image/gif"]
    data: str = Field(max_length=8_000_000)  # base64


class ChatIn(BaseModel):
    text: str = Field(min_length=1, max_length=20_000)
    conversation: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9:_-]{1,80}$")
    agent: str | None = None
    model: Literal["mistral-small", "mistral-medium", "mistral-large"] | None = None
    images: list[ImageIn] = Field(default_factory=list, max_length=4)


class DecisionIn(BaseModel):
    decision: Literal["approve", "reject"]
    arguments: dict[str, Any] | None = None  # arguments corrigés par Grégoire avant validation


class IntegrationIn(BaseModel):
    values: dict[str, str] = Field(default_factory=dict, max_length=10)


class GoogleAccountIn(BaseModel):
    label: str = Field(default="", max_length=80)
    url: str = Field(min_length=10, max_length=500)
    token: str = Field(min_length=20, max_length=200)


class OutlookStartIn(BaseModel):
    label: str = Field(default="", max_length=80)


class RunIn(BaseModel):
    text: str | None = Field(default=None, max_length=5000)


class ReadIn(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=500)  # absent : tout marquer comme lu


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=10, max_length=100)


class SubscriptionIn(BaseModel):
    endpoint: str = Field(pattern=r"^https://", max_length=1000)
    expirationTime: int | None = None  # noqa: N815 - nom imposé par PushSubscription.toJSON()
    keys: PushKeys


class UnsubscribeIn(BaseModel):
    endpoint: str = Field(max_length=1000)


def create_app(settings: Settings | None = None, orchestrator: Orchestrator | None = None) -> FastAPI:
    s = settings or get_settings()
    orch = orchestrator or Orchestrator(s)
    auth = Auth(s)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await orch.start()
        # Toujours lancé : le brief du matin ; les agents seulement si SCHEDULER_ENABLED=true.
        scheduler = build_scheduler(orch)
        scheduler.start()
        try:
            yield
        finally:
            scheduler.shutdown(wait=False)
            await orch.stop()

    app = FastAPI(title="agents-hub", lifespan=lifespan, docs_url=None, redoc_url=None)
    app.state.orch = orch
    user = Depends(auth)

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {"ok": True, "agents": len(orch.agents)}

    @app.post("/chat")
    async def chat(body: ChatIn, _: str = user) -> StreamingResponse:
        if body.agent and body.agent not in orch.agents:
            raise HTTPException(404, "agent inconnu")

        async def events():
            try:
                async for ev in orch.chat(
                    body.text,
                    body.conversation,
                    body.agent,
                    body.model,
                    [i.model_dump() for i in body.images],
                ):
                    yield f"data: {json.dumps(ev, ensure_ascii=False, default=str)}\n\n"
            except Exception as e:  # noqa: BLE001 - l'erreur est rendue dans le flux
                log.exception("chat en échec")
                yield f"data: {json.dumps({'type': 'error', 'message': f'{type(e).__name__}: {e}'})}\n\n"

        return StreamingResponse(
            events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"}
        )

    @app.get("/agents")
    async def agents(_: str = user) -> dict[str, Any]:
        return orch.describe()

    @app.post("/agents/{slug}/run", status_code=202)
    async def run_agent(slug: str, body: RunIn, _: str = user) -> dict[str, Any]:
        if slug not in orch.agents:
            raise HTTPException(404, "agent inconnu")
        orch._background(orch.run_scheduled(slug, body.text))
        return {"ok": True, "agent": slug}

    @app.get("/approvals")
    async def approvals(status: str | None = Query("pending"), _: str = user) -> list[dict[str, Any]]:
        if status not in (None, "pending", "approved", "rejected", "executed", "failed", "all"):
            raise HTTPException(400, "statut inconnu")
        return await orch.store.list_approvals(None if status == "all" else status)

    @app.get("/approvals/{approval_id}")
    async def approval(approval_id: str, _: str = user) -> dict[str, Any]:
        found = await orch.store.get_approval(approval_id)
        if not found:
            raise HTTPException(404, "demande introuvable")
        return found

    @app.post("/approvals/{approval_id}")
    async def decide(approval_id: str, body: DecisionIn, _: str = user) -> dict[str, Any]:
        out = await orch.decide(approval_id, body.decision, body.arguments)
        if not out["ok"] and out.get("error") == "demande introuvable":
            raise HTTPException(404, out["error"])
        return out

    @app.get("/kg/entity")
    async def kg_entity(name: str = Query(min_length=1, max_length=120), _: str = user) -> Any:
        try:
            return await orch.kg.call("get_entity", {"name": name})
        except Exception as e:  # noqa: BLE001
            raise HTTPException(502, f"knowledge graph indisponible ({type(e).__name__})") from e

    @app.get("/kg/search")
    async def kg_search(q: str = Query(min_length=1, max_length=2000), _: str = user) -> dict[str, Any]:
        ctx = await orch.kg.search_context(q)
        if ctx.error:
            raise HTTPException(502, "knowledge graph indisponible")
        return {"context": ctx.text, "facts": ctx.facts, "tokens": ctx.tokens, "latency_ms": ctx.latency_ms}

    @app.get("/brief/today")
    async def brief(_: str = user) -> dict[str, Any]:
        return await orch.brief_today()

    @app.post("/brief/run", status_code=202)
    async def brief_run(_: str = user) -> dict[str, Any]:
        orch._background(orch.send_brief())
        return {"ok": True}

    @app.post("/transcribe")
    async def transcribe(request: Request, _: str = user) -> dict[str, Any]:
        """Dictée vocale : le corps de la requête est le fichier audio brut (Content-Type audio/*)."""
        data = await request.body()
        if not data or len(data) > MAX_AUDIO_BYTES:
            raise HTTPException(413 if data else 400, "audio vide ou trop long")
        try:
            text = await orch.transcribe(data, request.headers.get("content-type", "").split(";")[0].strip())
        except LLMError as e:
            raise HTTPException(502, str(e)) from e
        return {"text": text}

    @app.post("/extract")
    async def extract(request: Request, _: str = user) -> dict[str, Any]:
        """Lecture d'un PDF partagé : le corps est le PDF brut ; renvoie son texte."""
        data = await request.body()
        if request.headers.get("content-type", "").split(";")[0].strip() != "application/pdf" or not data:
            raise HTTPException(400, "PDF attendu (Content-Type application/pdf)")
        if len(data) > MAX_PDF_BYTES:
            raise HTTPException(413, "PDF trop volumineux")
        try:
            text = await orch.extract_pdf(data)
        except LLMError as e:
            raise HTTPException(502, str(e)) from e
        return {"text": text[:12_000], "truncated": len(text) > 12_000}

    # Page « Connecteurs » : clés saisies dans l'app, jamais renvoyées en entier.

    def _integration(integration_id: str) -> str:
        from .catalog import BY_ID

        if integration_id not in BY_ID:
            raise HTTPException(404, "intégration inconnue")
        return integration_id

    @app.get("/integrations")
    async def integrations(_: str = user) -> list[dict[str, Any]]:
        return orch.integrations()

    @app.put("/integrations/{integration_id}")
    async def integration_save(integration_id: str, body: IntegrationIn, _: str = user) -> dict[str, Any]:
        try:
            await orch.save_integration(_integration(integration_id), body.values)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        return next(i for i in orch.integrations() if i["id"] == integration_id)

    @app.delete("/integrations/{integration_id}")
    async def integration_clear(integration_id: str, _: str = user) -> dict[str, Any]:
        await orch.clear_integration(_integration(integration_id))
        return next(i for i in orch.integrations() if i["id"] == integration_id)

    @app.post("/integrations/{integration_id}/test")
    async def integration_test(integration_id: str, _: str = user) -> dict[str, Any]:
        return await orch.test_integration(_integration(integration_id))

    # Comptes mail et agenda (Google par Apps Script, Outlook par Microsoft Graph), autant que l'on veut.

    from .mail import MailError, google_script, new_token

    @app.get("/mail/accounts")
    async def mail_accounts(_: str = user) -> list[dict[str, Any]]:
        return orch.mail.public()

    @app.post("/mail/google/script")
    async def mail_google_script(_: str = user) -> dict[str, Any]:
        token = new_token()
        return {"token": token, "script": google_script(token)}

    @app.post("/mail/google")
    async def mail_google_add(body: GoogleAccountIn, _: str = user) -> dict[str, Any]:
        try:
            return await orch.mail.add_google(body.label.strip(), body.url.strip(), body.token)
        except MailError as e:
            raise HTTPException(422, str(e)) from e

    @app.post("/mail/outlook/start")
    async def mail_outlook_start(body: OutlookStartIn, _: str = user) -> dict[str, Any]:
        try:
            return await orch.mail.outlook_start(body.label.strip())
        except MailError as e:
            raise HTTPException(422, str(e)) from e

    @app.get("/mail/outlook/pending/{pid}")
    async def mail_outlook_pending(pid: str, _: str = user) -> dict[str, Any]:
        p = orch.mail.pending.get(pid)
        if not p:
            raise HTTPException(404, "connexion inconnue")
        return {k: v for k, v in p.items() if k in ("status", "email", "error", "label")}

    @app.delete("/mail/accounts/{aid}")
    async def mail_remove(aid: str, _: str = user) -> dict[str, Any]:
        if not await orch.mail.remove(aid):
            raise HTTPException(404, "compte inconnu")
        return {"ok": True}

    @app.get("/usage")
    async def usage(_: str = user) -> dict[str, Any]:
        return await orch.usage()

    # Conversations (dont la Boîte de réception)

    @app.get("/conversations")
    async def conversations(_: str = user) -> list[dict[str, Any]]:
        return await orch.store.conversations()

    @app.get("/conversations/{conversation}/messages")
    async def conversation_messages(conversation: str, _: str = user) -> list[dict[str, Any]]:
        return await orch.store.messages(conversation)

    # Notifications et Web Push

    @app.get("/notifications")
    async def notifications(limit: int = Query(50, ge=1, le=200), _: str = user) -> dict[str, Any]:
        return {
            "items": await orch.store.list_notifications(limit),
            "unread": await orch.store.unread_notifications(),
        }

    @app.post("/notifications/read")
    async def notifications_read(body: ReadIn, _: str = user) -> dict[str, Any]:
        return {"updated": await orch.store.mark_notifications_read(body.ids)}

    @app.get("/push/vapid-public-key")
    async def vapid_public_key(_: str = user) -> dict[str, Any]:
        return {"key": s.vapid_public_key, "enabled": orch.notifier.push_enabled}

    @app.post("/push/subscribe")
    async def push_subscribe(body: SubscriptionIn, _: str = user) -> dict[str, Any]:
        if not orch.notifier.push_enabled:
            raise HTTPException(503, "Web Push non configuré (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)")
        await orch.store.add_subscription(body.model_dump(exclude_none=True))
        return {"ok": True}

    @app.post("/push/unsubscribe")
    async def push_unsubscribe(body: UnsubscribeIn, _: str = user) -> dict[str, Any]:
        return {"ok": await orch.store.remove_subscription(body.endpoint)}

    # Extension Chrome Autofill : son propre jeton (EXTENSION_TOKEN), pas celui de l'orchestrateur.
    app.include_router(extension_router(orch))

    if STATIC.exists():
        # Les fichiers de l'interface sont revalidés à chaque ouverture : une mise à jour arrive sans vider le cache.
        @app.middleware("http")
        async def revalidate_static(request: Request, call_next):
            response = await call_next(request)
            if request.url.path.startswith("/static/"):
                response.headers["Cache-Control"] = "no-cache"
            return response

        app.mount("/static", StaticFiles(directory=STATIC), name="static")

        # La page, le manifeste et le service worker sont publics dans l'app (Cloudflare Access les protège en
        # amont) ; les données passent par l'API protégée.
        @app.get("/", include_in_schema=False)
        async def index() -> FileResponse:
            return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})

        @app.get("/manifest.webmanifest", include_in_schema=False)
        async def manifest() -> FileResponse:
            return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json")

        @app.get("/sw.js", include_in_schema=False)
        async def service_worker() -> FileResponse:
            # À la racine pour que sa portée couvre toute l'app ; jamais mis en cache par le navigateur.
            return FileResponse(
                STATIC / "sw.js", media_type="text/javascript", headers={"Cache-Control": "no-cache"}
            )

    return app
