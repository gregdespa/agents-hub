"""Test d'intégration du serveur MCP : vrai transport HTTP streamable, tokens lecture et écriture."""

import asyncio
import socket
import threading

import httpx
import pytest
import uvicorn
from fastmcp import Client
from fastmcp.client.transports import StreamableHttpTransport
from fastmcp.exceptions import ToolError

from kg.backend import MemoryBackend
from kg.embed import HashingEmbedder
from kg.graph import KnowledgeGraph
from mcp_server.server import EnvTokenVerifier, build_app, create_server

from .conftest import seed_demo

READ = "r" * 40
WRITE = "w" * 40
CLAUDE = "c" * 40


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
async def server_url():
    kg = KnowledgeGraph(MemoryBackend(), HashingEmbedder(dim=256))
    await seed_demo(kg)
    app = build_app(create_server(kg, EnvTokenVerifier(READ, WRITE, claude_token=CLAUDE)), CLAUDE)
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        await asyncio.sleep(0.05)
    yield f"http://127.0.0.1:{port}/mcp", kg
    server.should_exit = True
    thread.join(timeout=5)


def _client(url: str, token: str | None) -> Client:
    return Client(StreamableHttpTransport(url, auth=token) if token else StreamableHttpTransport(url))


async def test_reader_sees_only_read_tools(server_url):
    url, _ = server_url
    async with _client(url, READ) as c:
        names = {t.name for t in await c.list_tools()}
        assert names == {"search_context", "get_entity", "get_summary", "list_pages", "read_page"}
        res = await c.call_tool("search_context", {"question": "projet Hapaxio"})
        assert "Hapaxio" in res.data["context"]
        with pytest.raises(ToolError):
            await c.call_tool("upsert_entities", {"entities": [{"name": "X", "type": "tool"}]})
        with pytest.raises(ToolError):
            await c.call_tool("append_to_page", {"slug": "cv", "entry": "x"})


async def test_claude_secret_url_manages_pages_only(server_url):
    url, kg = server_url
    secret = url.replace("/mcp", f"/c/{CLAUDE}/mcp")
    async with _client(secret, None) as c:  # aucun en-tête : le jeton est dans l'URL
        names = {t.name for t in await c.list_tools()}
        assert names == {
            "search_context",
            "get_entity",
            "get_summary",
            "list_pages",
            "read_page",
            "append_to_page",
            "write_page",
        }
        r = await c.call_tool(
            "append_to_page",
            {"slug": "hackathons", "entry": "Mistral x ClickHouse : finaliste", "title": "Hackathons"},
        )
        assert r.data["created"] is True and r.data["batch"].startswith("claude-")
        await c.call_tool("write_page", {"slug": "cv", "title": "CV", "text": "# CV\n\nIMT Nord Europe"})
        assert [p["slug"] for p in (await c.call_tool("list_pages", {})).data] == ["cv", "hackathons"]
        assert "IMT" in (await c.call_tool("read_page", {"slug": "cv"})).data["text"]
        assert (await c.call_tool("read_page", {"slug": "absente"})).data["found"] is False
        ctx = await c.call_tool("search_context", {"question": "finaliste hackathon ClickHouse"})
        assert "page hackathons" in ctx.data["context"]
        for tool, args in (
            ("upsert_entities", {"entities": [{"name": "X", "type": "tool"}]}),
            ("add_episode", {"source": "x", "text": "y"}),
        ):
            with pytest.raises(ToolError):
                await c.call_tool(tool, args)
        with pytest.raises(ToolError):
            await c.call_tool("write_page", {"slug": "../etc", "title": "x", "text": "x"})
    # Le même jeton marche aussi en en-tête (Claude Code)
    async with _client(url, CLAUDE) as c:
        assert (await c.call_tool("read_page", {"slug": "hackathons"})).data["title"] == "Hackathons"


async def test_wrong_secret_path_is_404(server_url):
    url, _ = server_url
    async with httpx.AsyncClient() as h:
        r = await h.post(url.replace("/mcp", f"/c/{'z' * 40}/mcp"), json={})
        assert r.status_code == 404
        r = await h.post(url.replace("/mcp", "/c//mcp"), json={})
        assert r.status_code == 404


async def test_writer_can_write_with_batch(server_url):
    url, kg = server_url
    async with _client(url, WRITE) as c:
        names = {t.name for t in await c.list_tools()}
        assert {
            "upsert_entities",
            "upsert_relations",
            "merge_entities",
            "write_summary",
            "mark_processed",
            "get_pending_episodes",
        } <= names
        res = await c.call_tool(
            "upsert_entities",
            {"entities": [{"name": "Mistral", "type": "tool"}], "batch": "ingestion-2026-12-08"},
        )
        assert res.data["batch"] == "ingestion-2026-12-08"
        pending = await c.call_tool("get_pending_episodes", {"limit": 5})
        assert len(pending.data) == 4
    assert (await kg.get_entity("mistral"))["name"] == "Mistral"
    assert len(await kg.backend.logs_for_batch("ingestion-2026-12-08")) == 1


async def test_validation_rejects_bad_input(server_url):
    url, _ = server_url
    async with _client(url, WRITE) as c:
        with pytest.raises(ToolError):
            await c.call_tool("upsert_entities", {"entities": [{"name": "X", "type": "inventé"}]})
        with pytest.raises(ToolError):
            await c.call_tool(
                "upsert_entities", {"entities": [{"name": f"E{i}", "type": "tool"} for i in range(51)]}
            )


async def test_missing_or_wrong_token_is_refused(server_url):
    url, _ = server_url
    for token in (None, "x" * 40):
        with pytest.raises(Exception):  # noqa: B017 - 401 levé par le transport
            async with _client(url, token) as c:
                await c.list_tools()


def test_verifier_requires_distinct_long_tokens():
    with pytest.raises(ValueError):
        EnvTokenVerifier("a" * 40, "a" * 40)
    with pytest.raises(ValueError):
        EnvTokenVerifier("short", "w" * 40)
