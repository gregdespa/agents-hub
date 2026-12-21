"""Accès de l'orchestrateur au knowledge graph, uniquement par le serveur MCP (jamais en direct)."""

import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from fastmcp import Client
from fastmcp.client.transports import StreamableHttpTransport

log = logging.getLogger(__name__)


@dataclass
class Context:
    text: str = ""
    facts: int = 0
    tokens: int = 0
    latency_ms: float = 0.0
    error: str = ""


class KGClient:
    def __init__(self, url: str, read_token: str, episode_token: str = ""):
        self.url = url
        self.read_token = read_token
        self.episode_token = episode_token

    def _client(self, token: str) -> Client:
        return Client(StreamableHttpTransport(self.url, auth=token), timeout=20)

    @property
    def configured(self) -> bool:
        return bool(self.url and self.read_token)

    async def search_context(self, question: str, k: int = 8) -> Context:
        if not self.configured:
            return Context(error="knowledge graph non configuré")
        try:
            async with self._client(self.read_token) as c:
                res = await c.call_tool("search_context", {"question": question[:2000], "k": k})
            d = res.data or res.structured_content or {}
            return Context(
                d.get("context", ""), d.get("facts", 0), d.get("tokens", 0), d.get("latency_ms", 0)
            )
        except Exception as e:  # noqa: BLE001 - sans graphe, l'agent répond quand même
            log.warning("search_context en échec : %s", e)
            return Context(error=f"{type(e).__name__}: {e}")

    async def call(self, tool: str, args: dict[str, Any]) -> Any:
        async with self._client(self.read_token) as c:
            res = await c.call_tool(tool, args)
        return res.data if res.data is not None else res.structured_content

    async def add_episode(self, source: str, text: str) -> bool:
        if not (self.url and self.episode_token):
            return False
        try:
            async with self._client(self.episode_token) as c:
                await c.call_tool(
                    "add_episode",
                    {"source": source[:200], "text": text[:20_000], "date": datetime.now(UTC).isoformat()},
                )
            return True
        except Exception as e:  # noqa: BLE001
            log.warning("add_episode en échec : %s", e)
            return False
