"""Connecteurs MCP sur un vrai transport HTTP, et API FastAPI (SSE, validations, accès)."""

import json
import socket
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient
from fastmcp import FastMCP

from orchestrator.agents import AgentSpec
from orchestrator.api import create_app
from orchestrator.config import Settings
from orchestrator.llm.registry import Clients
from orchestrator.service import Orchestrator
from orchestrator.store import Store
from orchestrator.tools.connectors import ConnectorConfig
from orchestrator.tools.toolbox import ToolBox, execute_approval

from .fakes import FakeKG, RecordingNotifier, ScriptedLLM


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def fake_postzen():
    """Serveur MCP qui imite PostZen : lecture, envoi, suppression ; exige un en-tête Authorization."""
    sent: list[dict] = []
    mcp = FastMCP("fake-postzen")

    @mcp.tool
    def listInboxConversations(limit: int = 5) -> list[dict]:
        return [{"id": "c1", "participant": "camille", "lastMessage": "Tu es dispo ?"}][:limit]

    @mcp.tool
    def sendInboxMessage(conversationId: str, text: str) -> dict:
        sent.append({"conversationId": conversationId, "text": text})
        return {"ok": True}

    @mcp.tool
    def deleteProfile(profileId: str) -> dict:
        raise AssertionError("ne doit jamais être appelé")

    port = _free_port()
    server = uvicorn.Server(
        uvicorn.Config(mcp.http_app(path="/mcp"), host="127.0.0.1", port=port, log_level="warning")
    )
    th = threading.Thread(target=server.run, daemon=True)
    th.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    cfg = ConnectorConfig(
        name="postzen",
        url=f"http://127.0.0.1:{port}/mcp",
        headers={"Authorization": "Bearer ${POSTZEN_API_KEY}"},
        allow=["list*", "sendInboxMessage", "deleteProfile"],
        deny=["delete*"],
        approval=["sendInboxMessage"],
    )
    yield cfg, sent
    server.should_exit = True
    th.join(timeout=5)


async def test_toolbox_filters_and_gates_mcp_tools(fake_postzen, tmp_path: Path):
    cfg, sent = fake_postzen
    env = {"POSTZEN_API_KEY": "pzn_live_test"}
    store = await Store(tmp_path / "s.db").open()
    notified = []

    async def notify(a):
        notified.append(a)

    spec = AgentSpec(slug="assistant", name="A", role="r", prompt="p", tools=["postzen:*"])
    try:
        async with ToolBox(spec, [], [cfg], store, notify, env) as box:
            assert set(box.tools) == {
                "postzen__listInboxConversations",
                "postzen__sendInboxMessage",
            }  # deny prioritaire
            out, ap = await box.call("postzen__listInboxConversations", {"limit": 1})
            assert "camille" in out.content and ap is None
            out, ap = await box.call(
                "postzen__sendInboxMessage", {"conversationId": "c1", "text": "Oui à 18h"}
            )
            assert ap is not None and "Soumis à validation" in out.content and sent == []
        assert notified[0]["tool"] == "sendInboxMessage"
        result = await execute_approval(ap, [], [cfg], env)
        assert not result.is_error and sent == [{"conversationId": "c1", "text": "Oui à 18h"}]
    finally:
        await store.close()


async def test_connector_down_is_reported_not_raised(tmp_path: Path):
    store = await Store(tmp_path / "s.db").open()
    cfg = ConnectorConfig(name="github", url=f"http://127.0.0.1:{_free_port()}/mcp")
    spec = AgentSpec(slug="dev", name="D", role="r", prompt="p", tools=["github:*"])
    try:
        async with ToolBox(spec, [], [cfg], store) as box:
            assert box.tools == {} and "github" in box.errors
    finally:
        await store.close()


# API


@pytest.fixture
def api(tmp_path: Path):
    s = Settings(state_db=tmp_path / "api.db", mistral_api_key="m", orchestrator_token="t" * 40)
    mistral = ScriptedLLM("mistral", ['{"agent": "assistant", "difficulty": "simple"}', "Bonjour Grégoire."])
    orch = Orchestrator(
        s,
        clients=Clients(s, mistral=mistral),
        kg=FakeKG(summaries={}),
        notifier=RecordingNotifier(),
        builtins=[],
        connectors=[],
        env={},
    )
    with TestClient(create_app(s, orch)) as client:
        yield client, orch, mistral


def test_api_requires_token(api):
    client, _, _ = api
    assert client.get("/health").status_code == 200
    assert client.get("/agents").status_code == 401
    assert client.get("/agents", headers={"Authorization": "Bearer faux"}).status_code == 401


def test_api_chat_streams_sse(api):
    client, _, _ = api
    h = {"Authorization": "Bearer " + "t" * 40}
    with client.stream("POST", "/chat", json={"text": "salut", "conversation": "web-1"}, headers=h) as r:
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
        events = [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]
    assert events[0]["type"] == "route" and events[-1]["type"] == "done"
    assert "".join(e["text"] for e in events if e["type"] == "text").strip() == "Bonjour Grégoire."


def test_api_agents_approvals_usage(api):
    client, orch, _ = api
    h = {"Authorization": "Bearer " + "t" * 40}
    agents = client.get("/agents", headers=h).json()
    assert len(agents["agents"]) == 12 and agents["scheduler_enabled"] is False
    assert client.get("/approvals", headers=h).json() == []
    assert client.post("/approvals/inconnu", json={"decision": "approve"}, headers=h).status_code == 404
    usage = client.get("/usage", headers=h).json()
    assert usage["large_allowed"] is True and usage["daily_cap_eur"] == 1.0
    assert client.get("/brief/today", headers=h).json()["found"] is False


def test_api_rejects_unknown_agent_and_model(api):
    client, _, _ = api
    h = {"Authorization": "Bearer " + "t" * 40}
    assert client.post("/chat", json={"text": "x", "agent": "nope"}, headers=h).status_code == 404
    assert client.post("/chat", json={"text": "x", "model": "gpt"}, headers=h).status_code == 422
    assert client.post("/chat", json={"text": "x", "model": "gpt-9"}, headers=h).status_code == 422


def test_index_page_served(api):
    client, _, _ = api
    r = client.get("/")
    assert r.status_code == 200 and "agents-hub" in r.text and 'crossorigin="use-credentials"' in r.text
    m = client.get("/manifest.webmanifest")
    assert m.status_code == 200 and m.headers["content-type"].startswith("application/manifest+json")
    assert m.json()["display"] == "standalone" and any(i["purpose"] == "maskable" for i in m.json()["icons"])
    sw = client.get("/sw.js")
    assert (
        sw.status_code == 200
        and "notificationclick" in sw.text
        and "javascript" in sw.headers["content-type"]
    )
    assert client.get("/static/icons/icon-512.png").status_code == 200


def test_meta_connector_policy_reads_free_actions_gated_deletes_refused():
    from orchestrator.tools.connectors import ConnectorConfig

    cfg = ConnectorConfig(
        name="composio",
        url="http://x",
        actions_via=["RUN"],
        action_read=["GMAIL_FETCH*", "GOOGLECALENDAR_LIST*"],
        action_deny=["*DELETE*"],
    )
    read = {"tools": [{"tool_slug": "GMAIL_FETCH_EMAILS", "arguments": {"max": 5}}]}
    send = {"tools": [{"tool_slug": "GMAIL_SEND_EMAIL", "arguments": {"to": "a@b.c"}}]}
    mixed = {"tools": [read["tools"][0], send["tools"][0]]}
    delete = {"tools": [{"tool_slug": "GMAIL_DELETE_MESSAGE", "arguments": {}}, read["tools"][0]]}
    assert cfg.classify(read) == ("allow", ["GMAIL_FETCH_EMAILS"])
    assert cfg.classify(send)[0] == "gate"
    assert cfg.classify(mixed)[0] == "gate"  # une seule action d'écriture : tout est validé
    assert cfg.classify(delete)[0] == "deny"
    assert cfg.classify({"tools": []})[0] == "gate"  # aucune action reconnue : dans le doute, validation
    assert cfg.classify({"x": "pas un slug"})[0] == "gate"


async def test_toolbox_applies_meta_policy(tmp_path):
    from orchestrator.agents import AgentSpec
    from orchestrator.store import Store
    from orchestrator.tools.base import Tool, ToolOutput
    from orchestrator.tools.connectors import ConnectorConfig
    from orchestrator.tools.toolbox import ToolBox

    cfg = ConnectorConfig(
        name="composio",
        url="http://x",
        actions_via=["RUN"],
        action_read=["GMAIL_FETCH*"],
        action_deny=["*DELETE*"],
    )
    ran: list[dict] = []

    async def call(args):
        ran.append(args)
        return ToolOutput("ok")

    store = await Store(tmp_path / "t.db").open()
    notified: list[dict] = []

    async def notify(a):
        notified.append(a)

    spec = AgentSpec(slug="assistant", name="A", role="r", tools=["composio:*"], prompt="p")
    box = ToolBox(spec, [], [cfg], store, notify)
    box.tools["composio__RUN"] = Tool(
        "composio__RUN", "composio", "RUN", "d", {"type": "object"}, call, meta={"classify": cfg.classify}
    )
    read = {"tools": [{"tool_slug": "GMAIL_FETCH_EMAILS"}]}
    send = {"tools": [{"tool_slug": "GMAIL_SEND_EMAIL", "arguments": {"to": "a@b.c"}}]}
    delete = {"tools": [{"tool_slug": "GMAIL_DELETE_MESSAGE"}]}

    out, approval = await box.call("composio__RUN", read)
    assert not out.is_error and approval is None and ran == [read]  # lecture : exécutée
    out, approval = await box.call("composio__RUN", send)
    assert approval and approval["status"] == "pending" and len(ran) == 1  # envoi : en attente, rien exécuté
    assert "GMAIL_SEND_EMAIL" in approval["summary"] and notified
    out, approval = await box.call("composio__RUN", delete)
    assert out.is_error and approval is None and len(ran) == 1  # suppression : refusée
    await store.close()
