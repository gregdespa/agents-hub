"""Journalisation de chaque appel LLM dans ClickHouse (table llm_calls), par lots et en arrière-plan.

Les réponses ne sont jamais ralenties : les lignes vont dans une file, envoyées toutes les FLUSH_S secondes ou
par paquets de BATCH lignes. Sans CLICKHOUSE_URL, les lignes sont simplement ignorées.
"""

import asyncio
import contextlib
import logging
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any

log = logging.getLogger(__name__)

COLUMNS = [
    "ts",
    "conversation",
    "agent",
    "provider",
    "model",
    "turn",
    "mode",
    "tokens_in",
    "tokens_out",
    "cached_tokens",
    "cost_eur",
    "latency_ms",
    "context_tokens",
    "kg_hits",
    "tool_calls",
    "error",
    "kg_latency_ms",
]


@dataclass
class LLMCall:
    agent: str
    provider: str
    model: str
    conversation: str = ""
    turn: int = 0
    mode: str = "chat"
    tokens_in: int = 0
    tokens_out: int = 0
    cached_tokens: int = 0
    cost_eur: float = 0.0
    latency_ms: int = 0
    context_tokens: int = 0
    kg_hits: int = 0
    tool_calls: int = 0
    error: str = ""
    kg_latency_ms: int = 0  # durée de search_context (premier tour seulement)
    ts: datetime = field(default_factory=lambda: datetime.now(UTC))

    def row(self) -> list[Any]:
        d = asdict(self)
        return [d[c] for c in COLUMNS]


class ObsLogger:
    BATCH = 100
    FLUSH_S = 5.0

    def __init__(
        self,
        url: str = "",
        user: str = "default",
        password: str = "",
        database: str = "default",
        client: Any = None,
    ):
        self.url, self.user, self.password, self.database = url, user, password, database
        self._client = client
        self._queue: asyncio.Queue[LLMCall] = asyncio.Queue(maxsize=10_000)
        self._task: asyncio.Task | None = None

    @property
    def enabled(self) -> bool:
        return bool(self.url) or self._client is not None

    async def start(self) -> None:
        if self.enabled and self._task is None:
            self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None
        await self.flush()

    def log(self, call: LLMCall) -> None:
        if not self.enabled:
            return
        try:
            self._queue.put_nowait(call)
        except asyncio.QueueFull:
            log.warning("file d'observabilité pleine : ligne perdue")

    async def _get_client(self) -> Any:
        if self._client is None:
            from urllib.parse import urlparse

            import clickhouse_connect

            u = urlparse(self.url)
            self._client = await clickhouse_connect.get_async_client(
                host=u.hostname,
                port=u.port or 8443,
                secure=u.scheme == "https",
                username=self.user,
                password=self.password,
                database=self.database,
            )
        return self._client

    async def flush(self) -> int:
        rows = []
        while not self._queue.empty() and len(rows) < self.BATCH:
            rows.append(self._queue.get_nowait().row())
        if not rows:
            return 0
        try:
            client = await self._get_client()
            await client.insert("llm_calls", rows, column_names=COLUMNS)
        except Exception as e:  # noqa: BLE001 - l'observabilité ne doit jamais casser une réponse
            log.warning("ClickHouse : %d lignes non écrites (%s)", len(rows), type(e).__name__)
        return len(rows)

    async def _loop(self) -> None:
        while True:
            await asyncio.sleep(self.FLUSH_S)
            while await self.flush() == self.BATCH:
                pass
