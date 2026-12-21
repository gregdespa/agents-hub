"""Assemble les outils d'un agent et applique la validation humaine aux outils d'action."""

import json
from collections.abc import Awaitable, Callable
from contextlib import AsyncExitStack
from typing import Any

from ..agents import AgentSpec
from ..llm.base import ToolSpec
from ..store import Store
from .base import Tool, ToolOutput
from .connectors import ConnectorConfig, ConnectorSession

ApprovalNotifier = Callable[[dict[str, Any]], Awaitable[None]]


def kg_connector(url: str, token: str) -> ConnectorConfig:
    """Le knowledge graph, vu par les agents avec le token lecture seule."""
    return ConnectorConfig(
        name="kg",
        description="Knowledge graph personnel (lecture seule)",
        url=url,
        headers={"Authorization": f"Bearer {token}"},
        allow=["search_context", "get_entity", "get_summary", "list_pages", "read_page"],
    )


class ToolBox:
    """Outils d'une exécution : à utiliser comme gestionnaire de contexte (ferme les sessions MCP)."""

    def __init__(
        self,
        agent: AgentSpec,
        builtins: list[Tool],
        connectors: list[ConnectorConfig],
        store: Store,
        notify_approval: ApprovalNotifier | None = None,
        env: dict[str, str] | None = None,
    ):
        self.agent = agent
        self.builtins = builtins
        wanted = agent.connectors()
        self.session = ConnectorSession([c for c in connectors if c.name in wanted], env)
        self.store = store
        self.notify_approval = notify_approval
        self.tools: dict[str, Tool] = {}
        self.web_searches = 0
        self._stack = AsyncExitStack()

    async def __aenter__(self) -> "ToolBox":
        await self._stack.enter_async_context(self.session)
        for t in self.builtins:
            if self.agent.allows(t.qualified):
                self.tools[t.name] = t
        for name in self.session.configs:
            for t in await self.session.tools(name):
                if self.agent.allows(t.qualified):
                    self.tools[t.name] = t
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self._stack.aclose()

    @property
    def errors(self) -> dict[str, str]:
        return self.session.errors

    def specs(self) -> list[ToolSpec]:
        out = []
        for t in self.tools.values():
            desc = t.description
            if t.gated:
                desc += " [Action soumise à la validation de Grégoire : l'appel crée une demande, rien n'est exécuté.]"
            elif t.meta.get("classify"):
                desc += (
                    " [Lecture : exécutée tout de suite. Toute autre action (envoi, création, modification) crée une "
                    "demande de validation pour Grégoire ; les suppressions sont refusées.]"
                )
            out.append(ToolSpec(name=t.name, description=desc, parameters=t.parameters))
        return out

    async def call(self, name: str, args: dict[str, Any]) -> tuple[ToolOutput, dict[str, Any] | None]:
        """Exécute un outil ; un outil d'action devient une demande de validation. Renvoie (résultat, validation)."""
        tool = self.tools.get(name)
        if not tool:
            return ToolOutput(f"Outil inconnu ou non autorisé : {name}", True), None
        if "_invalid_json" in args:
            return ToolOutput(
                "Arguments illisibles (JSON invalide) : renvoie l'appel avec un objet JSON valide.", True
            ), None
        gate = tool.gated
        gated_summary = ""
        if classify := tool.meta.get("classify"):
            verdict, slugs = classify(args)
            if verdict == "deny":
                return ToolOutput(
                    f"Action refusée par la politique de sécurité : {', '.join(slugs)}. Propose une autre voie.",
                    True,
                ), None
            gate = verdict == "gate"
            if gate:
                gated_summary = (
                    f"{', '.join(slugs) or 'action inconnue'} — {json.dumps(args, ensure_ascii=False)[:400]}"
                )
        if gate:
            summary = (
                gated_summary
                or args.get("text")
                or args.get("message")
                or args.get("body")
                or json.dumps(args, ensure_ascii=False)
            )
            approval_id = await self.store.create_approval(
                self.agent.slug, tool.source, tool.remote_name, args, str(summary)
            )
            approval = await self.store.get_approval(approval_id)
            if self.notify_approval and approval:
                await self.notify_approval(approval)
            return (
                ToolOutput(
                    f"Soumis à validation (demande {approval_id}) : rien n'a été envoyé. Grégoire validera ou refusera "
                    "dans l'app (notification et carte de validation)."
                ),
                approval,
            )
        if tool.qualified == "builtin:web_search":
            if self.web_searches >= self.agent.web_search_limit:
                return ToolOutput(
                    f"Limite de {self.agent.web_search_limit} recherches web atteinte pour cette exécution : "
                    "réponds avec ce que tu as.",
                    True,
                ), None
            self.web_searches += 1
        try:
            return await tool.call(args), None
        except Exception as e:  # noqa: BLE001 - l'erreur d'un outil est rendue au modèle, pas levée
            return ToolOutput(f"Erreur de l'outil {name} : {type(e).__name__}: {e}", True), None


async def execute_approval(
    approval: dict[str, Any],
    builtins: list[Tool],
    connectors: list[ConnectorConfig],
    env: dict[str, str] | None = None,
) -> ToolOutput:
    """Exécute exactement l'appel validé par Grégoire (mêmes arguments, éventuellement corrigés par lui)."""
    source, remote, args = approval["connector"], approval["tool"], approval["arguments"]
    for t in builtins:
        if t.source == source and t.remote_name == remote:
            return await t.call(args)
    cfg = next((c for c in connectors if c.name == source), None)
    if not cfg:
        return ToolOutput(f"Connecteur {source} indisponible : rien n'a été envoyé.", True)
    async with ConnectorSession([cfg], env) as session:
        return await session.call(source, remote, args)
