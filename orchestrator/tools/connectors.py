"""Connecteurs MCP externes déclarés dans orchestrator/connectors.yaml.

Chaque connecteur : URL MCP (HTTP streamable), en-têtes (secrets lus dans l'environnement : ${VAR}),
liste blanche d'outils (`allow`), liste noire (`deny`, prioritaire) et outils d'action soumis à validation
(`approval`). Un connecteur dont une variable requise manque est simplement ignoré.
"""

import json
import os
import re
from contextlib import AsyncExitStack
from fnmatch import fnmatchcase
from typing import Any

import yaml
from fastmcp import Client
from fastmcp.client.transports import StreamableHttpTransport
from pydantic import BaseModel, Field

from .base import Tool, ToolOutput, clip

ENV_REF = re.compile(r"\$\{([A-Z0-9_]+)\}")


class ConnectorConfig(BaseModel):
    name: str = Field(pattern=r"^[a-z][a-z0-9_]{1,20}$")
    description: str = ""
    url: str
    headers: dict[str, str] = Field(default_factory=dict)
    allow: list[str] = Field(default_factory=lambda: ["*"])
    deny: list[str] = Field(default_factory=list)
    approval: list[str] = Field(default_factory=list)
    timeout_s: float = 60
    # Connecteurs « méta » (ex. Composio Connect) : un seul outil exécute n'importe quelle action nommée dans ses
    # arguments. Le filtre porte alors sur ces actions : lecture libre, suppression refusée, tout le reste validé.
    actions_via: list[str] = Field(default_factory=list)
    action_read: list[str] = Field(default_factory=list)
    action_deny: list[str] = Field(default_factory=list)

    def missing_env(self, env: dict[str, str]) -> list[str]:
        refs = ENV_REF.findall(self.url) + [v for h in self.headers.values() for v in ENV_REF.findall(h)]
        return [r for r in refs if not env.get(r)]

    def resolved(self, env: dict[str, str]) -> tuple[str, dict[str, str]]:
        sub = lambda s: ENV_REF.sub(lambda m: env.get(m.group(1), ""), s)  # noqa: E731
        return sub(self.url), {k: sub(v) for k, v in self.headers.items()}

    def exposes(self, tool: str) -> bool:
        if any(fnmatchcase(tool, p) for p in self.deny):
            return False
        return any(fnmatchcase(tool, p) for p in self.allow)

    def classify(self, args: Any) -> tuple[str, list[str]]:
        """Pour un outil de `actions_via` : ("allow" | "gate" | "deny", actions trouvées).

        Doute (aucune action reconnue, action inconnue) : validation. Une seule action interdite : refus."""
        slugs = sorted(set(_find_slugs(args)))
        if any(fnmatchcase(x, p) for x in slugs for p in self.action_deny):
            return "deny", slugs
        if slugs and all(any(fnmatchcase(x, p) for p in self.action_read) for x in slugs):
            return "allow", slugs
        return "gate", slugs

    def gated(self, tool: str) -> bool:
        return any(fnmatchcase(tool, p) for p in self.approval)


SLUG_KEYS = {"tool_slug", "slug", "tool", "action", "tool_name"}
SLUG_RE = re.compile(r"^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$")


def _find_slugs(node: Any) -> list[str]:
    out: list[str] = []
    if isinstance(node, dict):
        for k, v in node.items():
            if k in SLUG_KEYS and isinstance(v, str) and SLUG_RE.match(v):
                out.append(v)
            else:
                out += _find_slugs(v)
    elif isinstance(node, list):
        for v in node:
            out += _find_slugs(v)
    return out


def load_connectors(
    path, env: dict[str, str] | None = None
) -> tuple[list[ConnectorConfig], dict[str, list[str]]]:
    """Renvoie les connecteurs utilisables et, pour les autres, les variables manquantes."""
    env = dict(os.environ) if env is None else env
    data = yaml.safe_load(open(path, encoding="utf-8")) or {}
    usable, skipped = [], {}
    for item in data.get("connectors", []):
        cfg = ConnectorConfig.model_validate(item)
        missing = cfg.missing_env(env)
        if missing:
            skipped[cfg.name] = missing
        else:
            usable.append(cfg)
    return usable, skipped


def tool_name(source: str, remote: str) -> str:
    name = re.sub(r"[^a-zA-Z0-9_-]", "_", f"{source}__{remote}")
    return name[:64]


def _content_to_output(result: Any) -> ToolOutput:
    parts: list[dict[str, Any]] = []
    for c in result.content or []:
        if getattr(c, "type", "") == "text":
            parts.append({"type": "text", "text": c.text})
        elif getattr(c, "type", "") == "image":
            parts.append(
                {
                    "type": "image",
                    "media_type": c.mimeType if hasattr(c, "mimeType") else c.mime_type,
                    "data": c.data,
                }
            )
    if not parts and result.structured_content is not None:
        parts.append(
            {"type": "text", "text": json.dumps(result.structured_content, ensure_ascii=False, default=str)}
        )
    if all(p["type"] == "text" for p in parts):
        return ToolOutput(
            clip("\n".join(p["text"] for p in parts) or "(résultat vide)"), bool(result.is_error)
        )
    return ToolOutput(parts, bool(result.is_error))


class ConnectorSession:
    """Clients MCP ouverts pour la durée d'une exécution d'agent (une session par connecteur)."""

    def __init__(self, configs: list[ConnectorConfig], env: dict[str, str] | None = None):
        self.configs = {c.name: c for c in configs}
        self.env = dict(os.environ) if env is None else env
        self._stack = AsyncExitStack()
        self._clients: dict[str, Client] = {}
        self.errors: dict[str, str] = {}

    async def __aenter__(self) -> "ConnectorSession":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self._stack.aclose()
        self._clients.clear()

    def _make_client(self, cfg: ConnectorConfig) -> Client:
        url, headers = cfg.resolved(self.env)
        return Client(StreamableHttpTransport(url, headers=headers), timeout=cfg.timeout_s)

    async def client(self, name: str) -> Client:
        if name not in self._clients:
            self._clients[name] = await self._stack.enter_async_context(self._make_client(self.configs[name]))
        return self._clients[name]

    async def tools(self, name: str) -> list[Tool]:
        cfg = self.configs[name]
        try:
            client = await self.client(name)
            raw = await client.list_tools()
        except Exception as e:  # noqa: BLE001 - un connecteur en panne ne doit pas bloquer l'agent
            self.errors[name] = f"{type(e).__name__}: {e}"
            return []
        out = []
        for t in raw:
            if not cfg.exposes(t.name):
                continue
            remote = t.name

            async def call(args: dict[str, Any], _remote: str = remote, _name: str = name) -> ToolOutput:
                return await self.call(_name, _remote, args)

            out.append(
                Tool(
                    name=tool_name(name, remote),
                    source=name,
                    remote_name=remote,
                    description=f"[{name}] {(t.description or '').strip()}"[:1024],
                    parameters=getattr(t, "input_schema", None) or {"type": "object", "properties": {}},
                    call=call,
                    gated=cfg.gated(remote),
                    meta={"classify": cfg.classify} if remote in cfg.actions_via else {},
                )
            )
        return out

    async def call(self, name: str, remote: str, args: dict[str, Any]) -> ToolOutput:
        cfg = self.configs.get(name)
        if not cfg or not cfg.exposes(remote):
            return ToolOutput(f"Outil {name}:{remote} non autorisé.", True)
        try:
            client = await self.client(name)
            result = await client.call_tool(remote, args, raise_on_error=False)
        except Exception as e:  # noqa: BLE001
            return ToolOutput(f"Connecteur {name} en panne : {type(e).__name__}: {e}", True)
        return _content_to_output(result)
