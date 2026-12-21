"""L'orchestrateur : relie routeur, graphe, agents, outils, validations, dépenses et observabilité."""

import asyncio
import logging
import os
import uuid
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from .agents import AgentSpec, load_agents
from .config import Settings
from .kg_client import Context, KGClient
from .llm.base import Message, Usage
from .llm.pricing import cost_eur
from .llm.registry import Clients
from .loop import Event, RunResult, run_agent
from .notify import Notifier
from .obs import ObsLogger
from .router import route
from .spend import SpendGuard
from .store import INBOX, Store
from .tools.base import Tool
from .tools.builtin import builtin_tools
from .tools.connectors import ConnectorConfig, load_connectors
from .tools.toolbox import ToolBox, execute_approval, kg_connector

log = logging.getLogger(__name__)
SCHEDULED_TEXT = "Exécution planifiée : aucune demande, déroule ta mission habituelle."


class Orchestrator:
    def __init__(
        self,
        settings: Settings,
        *,
        clients: Clients | None = None,
        kg: KGClient | None = None,
        notifier: Notifier | None = None,
        obs: ObsLogger | None = None,
        builtins: list[Tool] | None = None,
        connectors: list[ConnectorConfig] | None = None,
        env: dict[str, str] | None = None,
    ):
        self.s = settings
        self.env = dict(os.environ) if env is None else env
        self.clients = clients or Clients(settings)
        self.kg = kg or KGClient(settings.kg_mcp_url, settings.mcp_token_read, settings.mcp_token_episode)
        self.obs = obs or ObsLogger(
            settings.clickhouse_url,
            settings.clickhouse_user,
            settings.clickhouse_password,
            settings.clickhouse_database,
        )
        self.store = Store(settings.state_db, settings.timezone)
        self.notifier = notifier or Notifier(
            self.store, settings.vapid_public_key, settings.vapid_private_key, settings.vapid_subject
        )
        self.spend = SpendGuard(self.store, settings, self._notify_text)
        self._builtins = builtins
        self._connectors = connectors
        self._auto_builtins = builtins is None
        self._auto_connectors = connectors is None
        self.skipped_connectors: dict[str, list[str]] = {}
        self.agents: dict[str, AgentSpec] = {}
        from .mail import MailHub, mail_tools

        self.mail = MailHub(self.store, self.env)
        self._mail_tools = mail_tools(self.mail)
        self._tasks: set[asyncio.Task] = set()

    async def start(self) -> None:
        await self.store.open()
        self.agents = load_agents(self.s.agents_dir, self.s.prompts_dir)
        for name, value in (await self.store.secrets()).items():  # réglages saisis dans l'app : prioritaires
            self._apply_secret(name, value)
        await self.mail.refresh()
        self._load_tools()
        await self.obs.start()

    def _load_tools(self) -> None:
        if self._auto_builtins:
            self._builtins = builtin_tools(self.env, on_cost=self._tool_cost)
        if self._auto_connectors:
            self._connectors, self.skipped_connectors = load_connectors(self.s.connectors_file, self.env)
            if self.kg.configured:
                self._connectors.append(kg_connector(self.s.kg_mcp_url, self.s.mcp_token_read))

    def _apply_secret(self, name: str, value: str | None) -> None:
        if value:
            self.env[name] = value
        else:
            self.env.pop(name, None)
        if name == "MISTRAL_API_KEY":
            self.s.mistral_api_key = value or ""
            self.clients.reset()

    # Intégrations (page « Connecteurs »)

    def integrations(self) -> list[dict[str, Any]]:
        from .catalog import INTEGRATIONS

        active_connectors = {c.name for c in self.connectors}
        active_builtins = {t.name for t in self.builtins}
        out = []
        for i in INTEGRATIONS:
            fields = []
            for f in i.fields:
                v = self.env.get(f.env, "")
                shown = (("•••• " + v[-4:]) if len(v) > 8 else "••••") if (f.secret and v) else v
                fields.append(
                    {
                        "env": f.env,
                        "label": f.label,
                        "secret": f.secret,
                        "set": bool(v),
                        "value": shown,
                        "placeholder": f.placeholder,
                    }
                )
            complete = all(f["set"] for f in fields)
            if i.connector:
                active = i.connector in active_connectors
            elif i.builtin:
                active = i.builtin in active_builtins
            else:
                active = complete
            out.append(
                {
                    "id": i.id,
                    "name": i.name,
                    "description": i.description,
                    "help": i.help,
                    "link": i.link,
                    "fields": fields,
                    "configured": complete,
                    "active": active,
                }
            )
        return out

    async def save_integration(self, integration_id: str, values: dict[str, str]) -> None:
        from .catalog import BY_ID

        integ = BY_ID[integration_id]
        allowed = {f.env for f in integ.fields}
        for name, raw in values.items():
            if name not in allowed:
                raise ValueError(f"variable inconnue : {name}")
            value = raw.strip()
            if not value:
                continue  # champ laissé vide : on garde la valeur actuelle
            if len(value) > 2000 or any(ord(c) < 32 for c in value):
                raise ValueError(f"valeur invalide pour {name}")
            await self.store.set_secret(name, value)
            self._apply_secret(name, value)
        await self.mail.refresh()
        self._load_tools()

    async def clear_integration(self, integration_id: str) -> None:
        from .catalog import BY_ID

        for f in BY_ID[integration_id].fields:
            await self.store.delete_secret(f.env)
            self._apply_secret(f.env, None)
            self.env.pop(f.env, None)
        self._load_tools()

    async def test_integration(self, integration_id: str) -> dict[str, Any]:
        import httpx

        from .catalog import BY_ID
        from .tools.connectors import ConnectorSession

        integ = BY_ID[integration_id]
        missing = [f.env for f in integ.fields if not self.env.get(f.env)]
        if missing:
            return {"ok": False, "detail": f"à renseigner : {', '.join(missing)}"}
        if integ.id == "mistral":
            try:
                async with httpx.AsyncClient(timeout=20) as c:
                    r = await c.get(
                        f"{self.s.mistral_base_url}/models",
                        headers={"Authorization": f"Bearer {self.env['MISTRAL_API_KEY']}"},
                    )
            except httpx.HTTPError as e:
                return {"ok": False, "detail": f"Mistral injoignable ({type(e).__name__})"}
            return {
                "ok": r.status_code == 200,
                "detail": "clé valide" if r.status_code == 200 else f"refusée ({r.status_code})",
            }
        if integ.connector:
            cfg = next((c for c in self.connectors if c.name == integ.connector), None)
            if not cfg:
                return {"ok": False, "detail": "connecteur non chargé"}
            async with ConnectorSession([cfg], self.env) as session:
                tools = await session.tools(cfg.name)
                if session.errors:
                    return {"ok": False, "detail": session.errors[cfg.name][:200]}
                return {"ok": True, "detail": f"{len(tools)} outils disponibles"}
        return {"ok": None, "detail": "enregistré ; pas de test automatique pour cette intégration"}

    async def stop(self) -> None:
        for t in list(self._tasks):
            t.cancel()
        await self.obs.stop()
        await self.store.close()

    @property
    def builtins(self) -> list[Tool]:
        # Outils mail et agenda : présents dès qu'un compte est connecté (pages Connecteurs).
        return (self._builtins or []) + (self._mail_tools if self.mail.accounts else [])

    @property
    def connectors(self) -> list[ConnectorConfig]:
        return self._connectors or []

    async def _notify_text(self, title: str, text: str) -> None:
        await self.notifier.text(title, text)

    async def _tool_cost(self, model: str, usage: Usage) -> None:
        """Coût d'un outil qui appelle Mistral lui-même (web_search)."""
        await self.spend.record("mistral", model, "web_search", cost_eur(model, usage, self.s.usd_to_eur))

    def _background(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    def _toolbox(self, spec: AgentSpec) -> ToolBox:
        return ToolBox(spec, self.builtins, self.connectors, self.store, self.notifier.approval, self.env)

    def _wrap(self, spec: AgentSpec, text: str) -> str:
        return f"<{spec.payload_tag}>\n{text}\n</{spec.payload_tag}>" if spec.payload_tag else text

    # Conversation

    async def chat(
        self,
        text: str,
        conversation: str | None = None,
        agent: str | None = None,
        model: str | None = None,
        images: list[dict[str, str]] | None = None,
    ) -> AsyncIterator[Event]:
        conversation = conversation or uuid.uuid4().hex
        classifier = self.clients.get("mistral") if self.clients.available("mistral") else None
        r = await route(text, self.agents, classifier, self.s.mistral_small_model, explicit_agent=agent)
        forced = model or r.forced_model
        spec = self.agents[r.agent]
        yield {
            "type": "route",
            "conversation": conversation,
            "agent": spec.slug,
            "difficulty": r.difficulty,
            "method": r.method,
        }

        ctx = await self.kg.search_context(r.text) if r.text else Context()
        if ctx.error:
            yield {"type": "notice", "text": "Knowledge graph indisponible : réponse sans contexte."}

        messages: list[Message] = [
            {"role": m["role"], "content": m["content"]}
            for m in await self.store.history(conversation, limit=10)
        ]
        content: Any = self._wrap(spec, r.text)
        if images:
            content = [{"type": "text", "text": content}, *({"type": "image", **img} for img in images)]
        messages.append({"role": "user", "content": content})

        result = RunResult()
        async with self._toolbox(spec) as toolbox:
            async for ev in run_agent(
                spec=spec,
                messages=messages,
                toolbox=toolbox,
                clients=self.clients,
                spend=self.spend,
                settings=self.s,
                ctx=ctx,
                difficulty=r.difficulty,
                forced_model=forced,
                mode="chat",
                conversation=conversation,
                obs=self.obs,
                result=result,
            ):
                yield ev

        await self.store.add_message(conversation, "user", r.text, spec.slug)
        if result.text:
            await self.store.add_message(conversation, "assistant", result.text, spec.slug)
            # L'échange devient un épisode non traité : la routine de la nuit en extrait les faits.
            self._background(
                self.kg.add_episode(
                    f"chat:{spec.slug}:{conversation}", f"Grégoire : {r.text}\n\n{spec.name} : {result.text}"
                )
            )

    # Exécutions planifiées

    async def _execute(self, slug: str, text: str | None, conversation: str) -> RunResult:
        spec = self.agents[slug]
        ctx = await self.kg.search_context(f"{spec.role}. {text or ''}".strip())
        result = RunResult()
        body = self._wrap(spec, text) if text else SCHEDULED_TEXT
        messages: list[Message] = [{"role": "user", "content": body}]
        async with self._toolbox(spec) as toolbox:
            async for _ in run_agent(
                spec=spec,
                messages=messages,
                toolbox=toolbox,
                clients=self.clients,
                spend=self.spend,
                settings=self.s,
                ctx=ctx,
                mode="scheduled",
                conversation=conversation,
                obs=self.obs,
                result=result,
            ):
                pass
        return result

    async def run_scheduled(self, slug: str, text: str | None = None) -> RunResult:
        spec = self.agents[slug]
        result = await self._execute(slug, text, f"scheduled:{slug}")
        if result.error:
            body = f"Exécution en échec : {result.error}"
            await self.store.add_message(INBOX, "assistant", f"{spec.name} · {body}", slug)
            await self.notifier.notify("agent", f"{spec.name} : échec", body, f"/?conversation={INBOX}")
        elif result.text:
            await self.store.add_message(INBOX, "assistant", f"{spec.name}\n\n{result.text}", slug)
            await self.notifier.notify(
                "agent", f"{spec.name} : terminé", result.text[:240], f"/?conversation={INBOX}"
            )
            await self.kg.add_episode(f"agent:{slug}", f"{spec.name} (exécution planifiée) : {result.text}")
        return result

    # Validations

    async def decide(
        self, approval_id: str, decision: str, arguments: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        approval = await self.store.get_approval(approval_id)
        if not approval:
            return {"ok": False, "error": "demande introuvable"}
        if approval["status"] != "pending":
            return {"ok": False, "error": f"demande déjà traitée ({approval['status']})"}
        if decision == "reject":
            await self.store.decide_approval(approval_id, "rejected")
            return {"ok": True, "status": "rejected"}
        if decision != "approve":
            return {"ok": False, "error": "décision inconnue"}
        if arguments is not None:
            await self.store.update_approval_arguments(approval_id, arguments)
        if not await self.store.decide_approval(approval_id, "approved"):
            return {"ok": False, "error": "demande déjà traitée"}
        approval = await self.store.get_approval(approval_id)
        assert approval is not None
        out = await execute_approval(approval, self.builtins, self.connectors, self.env)
        text = out.content if isinstance(out.content, str) else "(résultat non textuel)"
        status = "failed" if out.is_error else "executed"
        await self.store.finish_approval(approval_id, status, text)
        if not out.is_error:
            self._background(
                self.kg.add_episode(
                    f"action:{approval['connector']}:{approval['tool']}",
                    f"Action validée par Grégoire ({approval['agent']}) : {approval['summary']}",
                )
            )
        return {"ok": not out.is_error, "status": status, "result": text[:1000]}

    # Divers

    async def brief_today(self) -> dict[str, Any]:
        day = datetime.now(ZoneInfo(self.s.timezone)).strftime("%Y-%m-%d")
        try:
            data = await self.kg.call("get_summary", {"scope": f"brief:{day}"})
        except Exception as e:  # noqa: BLE001
            return {"found": False, "date": day, "error": type(e).__name__}
        return {"date": day, **(data or {"found": False})}

    async def _live_brief(self, summary: str) -> str:
        """Brief enrichi : l'assistant lit l'agenda, les mails importants (toutes les boîtes), les DM non lus."""
        prompt = (
            "Prépare le brief du jour de Grégoire, court et lisible sur téléphone, en quatre rubriques : "
            "Agenda (rendez-vous d'aujourd'hui et de demain), Mails importants (toutes les boîtes connectées, "
            "seulement ce qui demande une réponse ou une décision), Messages (DM Instagram et WhatsApp non lus), "
            "Priorités (d'après la synthèse ci-dessous). Une source indisponible : une ligne pour le dire, "
            "jamais d'invention. Ne réponds à personne et n'envoie rien."
        )
        if summary:
            prompt += f"\n\nSynthèse de la nuit :\n{summary}"
        try:
            result = await self._execute("assistant", prompt, "scheduled:brief")
        except Exception:  # noqa: BLE001 - le brief de secours (synthèse du graphe) prend le relais
            log.exception("brief enrichi en échec")
            return ""
        return "" if result.error else result.text

    async def _brief_footer(self) -> str:
        pending = len(await self.store.list_approvals("pending"))
        b = await self.spend.budget()
        lines = [f"Validations en attente : {pending}" if pending else "Aucune validation en attente."]
        lines.append(f"Mistral : {b.day_eur:.2f} € aujourd'hui, {b.month_eur:.2f} € ce mois-ci.")
        return "\n".join(lines)

    async def send_brief(self) -> bool:
        """Brief du matin : message dans la Boîte de réception et notification.

        Enrichi par un agent (agenda, mails, DM) si BRIEF_LIVE ; sinon, ou en cas d'échec, la synthèse du graphe.
        Rien n'est envoyé si les deux manquent."""
        b = await self.brief_today()
        summary = b.get("text") or ""
        text = ""
        if self.s.brief_live and self.clients.available("mistral"):
            text = await self._live_brief(summary)
        text = text or summary
        if not text:
            log.info("pas de brief pour %s", b.get("date"))
            return False
        footer = await self._brief_footer()
        await self.store.add_message(
            INBOX, "assistant", f"Brief du {b['date']}\n\n{text}\n\n{footer}", "brief"
        )
        await self.notifier.notify("brief", f"Brief du {b['date']}", text[:240], f"/?conversation={INBOX}")
        return True

    # Voix et documents

    async def transcribe(self, data: bytes, mime: str) -> str:
        from .media import transcribe as run

        t = await run(
            data, mime, self.s.mistral_api_key, self.s.mistral_transcribe_model, self.s.mistral_base_url
        )
        await self.spend.record(
            "mistral", self.s.mistral_transcribe_model, "voix", t.cost_usd * self.s.usd_to_eur
        )
        return t.text

    async def extract_pdf(self, data: bytes) -> str:
        from .media import extract_pdf as run

        e = await run(data, self.s.mistral_api_key, self.s.mistral_ocr_model, self.s.mistral_base_url)
        await self.spend.record("mistral", self.s.mistral_ocr_model, "pdf", e.cost_usd * self.s.usd_to_eur)
        return e.text

    async def usage(self) -> dict[str, Any]:
        b = await self.spend.budget()
        return {
            "today_eur": round(b.day_eur, 4),
            "month_eur": round(b.month_eur, 4),
            "daily_cap_eur": b.day_cap,
            "monthly_cap_eur": b.month_cap,
            "large_allowed": b.large_allowed,
            "by_day": await self.store.spend_by_day(30),
        }

    def describe(self) -> dict[str, Any]:
        available = {c.name for c in self.connectors} | {t.source for t in self.builtins}
        return {
            "agents": [
                {
                    "slug": a.slug,
                    "name": a.name,
                    "role": a.role,
                    "default_model": a.default_model,
                    "schedule": a.schedule,
                    "tools": a.tools,
                    "connectors": sorted(a.connectors()),
                    "missing": sorted(a.connectors() - available),
                }
                for a in self.agents.values()
            ],
            "connectors": sorted(c.name for c in self.connectors),
            "builtins": sorted(t.name for t in self.builtins),
            "skipped_connectors": self.skipped_connectors,
            "scheduler_enabled": self.s.scheduler_enabled,
            "push_enabled": self.notifier.push_enabled,
        }
