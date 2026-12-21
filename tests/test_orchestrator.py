import asyncio
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx

from orchestrator.agents import AgentSpec, load_agents
from orchestrator.config import ROOT, Settings
from orchestrator.llm.base import LLMError, Usage
from orchestrator.llm.mistral import to_openai_messages
from orchestrator.llm.pricing import cost_eur
from orchestrator.llm.registry import Clients
from orchestrator.loop import choose_model
from orchestrator.router import parse_overrides, route
from orchestrator.service import Orchestrator
from orchestrator.tools.base import Tool, ToolOutput
from orchestrator.tools.builtin import (
    Waha,
    allowed_file_url,
    builtin_tools,
    mistral_web_search,
    web_fetch,
    whatsapp_tools,
)
from orchestrator.tools.connectors import load_connectors

from .fakes import FakeKG, RecordingNotifier, ScriptedLLM, tc

# Agents et configuration


def test_all_agent_yaml_files_load():
    agents = load_agents(ROOT / "agents", ROOT / "prompts")
    assert set(agents) == {
        "assistant",
        "dev",
        "etudes",
        "business",
        "jarvis",
        "veille",
        "leads",
        "stage",
        "social",
        "nutrition",
        "sport",
        "livres",
    }
    jarvis = agents["jarvis"]
    assert "Règles communes" in jarvis.system_prompt and "{{SLUG}}" not in jarvis.system_prompt
    assert jarvis.payload_tag == "routine-fire-payload" and jarvis.schedule == []
    assert agents["dev"].default_model == "mistral-large"
    assert agents["veille"].allows("builtin:web_search") and agents["veille"].web_search_limit == 10
    assert all(a.default_model.startswith("mistral-") for a in agents.values())


def test_agent_tool_patterns():
    spec = AgentSpec(
        slug="x1", name="X", role="r", tools=["kg:*", "postzen:list*", "builtin:sql"], prompt="p"
    )
    assert (
        spec.allows("kg:search_context") and spec.allows("postzen:listPosts") and spec.allows("builtin:sql")
    )
    assert not spec.allows("postzen:createPost") and not spec.allows("builtin:web_fetch")
    assert spec.connectors() == {"kg", "postzen"}


def test_connectors_yaml_skips_missing_env_and_filters_tools():
    usable, skipped = load_connectors(ROOT / "connectors.yaml", {"POSTZEN_API_KEY": "pzn_live_x"})
    assert [c.name for c in usable] == ["postzen"]
    assert set(skipped) == {"composio", "github", "browser"}
    pz = usable[0]
    assert pz.resolved({"POSTZEN_API_KEY": "k"})[1]["Authorization"] == "Bearer k"
    assert (
        pz.exposes("listInboxConversations")
        and not pz.exposes("deleteProfile")
        and not pz.exposes("createWebhook")
    )
    assert pz.gated("sendInboxMessage") and not pz.gated("listPosts")
    usable, _ = load_connectors(
        ROOT / "connectors.yaml", {"COMPOSIO_MCP_URL": "https://x", "COMPOSIO_API_KEY": "k"}
    )
    composio = usable[0]
    assert composio.exposes("COMPOSIO_MULTI_EXECUTE_TOOL") and composio.exposes("COMPOSIO_SEARCH_TOOLS")
    # jamais exposés : exécution de code, shell distant, proxy, gestion des connexions
    assert not any(
        composio.exposes(t)
        for t in (
            "COMPOSIO_REMOTE_BASH_TOOL",
            "COMPOSIO_REMOTE_WORKBENCH",
            "COMPOSIO_PROXY_EXECUTE",
            "COMPOSIO_MANAGE_CONNECTIONS",
        )
    )
    assert composio.headers["x-consumer-api-key"] == "${COMPOSIO_API_KEY}"


# Modèles et routage


def test_choose_model_takes_stronger_of_default_and_difficulty():
    spec = AgentSpec(slug="a1", name="A", role="r", default_model="mistral-medium", prompt="p")
    assert choose_model(spec, "simple", None, "chat") == "mistral-medium"
    assert choose_model(spec, "difficile", None, "chat") == "mistral-large"
    assert choose_model(spec, "difficile", "mistral-small", "chat") == "mistral-small"
    assert choose_model(spec, "difficile", None, "scheduled") == "mistral-medium"


def test_parse_overrides():
    agents = {"dev": None, "assistant": None}
    assert parse_overrides("/large @dev corrige ça", agents) == ("corrige ça", "mistral-large", "dev")
    assert parse_overrides("@inconnu salut", agents) == ("@inconnu salut", None, None)
    assert parse_overrides("/mistral bonjour", agents)[1] == "mistral-medium"


async def test_route_uses_classifier_then_keywords():
    agents = load_agents(ROOT / "agents", ROOT / "prompts")
    llm = ScriptedLLM("mistral", ['{"agent": "dev", "difficulty": "difficile"}'])
    r = await route("pourquoi mon test échoue", agents, llm, "m")
    assert (r.agent, r.difficulty, r.method) == ("dev", "difficile", "llm")
    assert llm.calls[0]["json_mode"] is True
    broken = ScriptedLLM("mistral", [LLMError("panne")])
    r = await route("réponds à mon dm instagram", agents, broken, "m")
    assert r.agent == "assistant" and r.method == "keywords"


# Conversions de messages


def test_message_conversions():
    msgs = [
        {"role": "user", "content": "salut"},
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [{"id": "toolu_01ABC", "name": "sql", "arguments": {"query": "select 1"}}],
        },
        {"role": "tool", "tool_call_id": "toolu_01ABC", "name": "sql", "content": "1 ligne"},
        {
            "role": "tool",
            "tool_call_id": "toolu_02",
            "name": "f",
            "content": [{"type": "image", "media_type": "image/png", "data": "AA=="}],
        },
    ]
    oa = to_openai_messages("sys", msgs)
    assert oa[2]["tool_calls"][0]["id"] == oa[3]["tool_call_id"] and len(oa[3]["tool_call_id"]) == 9
    assert (
        oa[-1]["role"] == "user" and oa[-1]["content"][1]["type"] == "image_url"
    )  # image après les résultats


def test_pricing():
    usage = Usage(tokens_in=1_000_000, tokens_out=1_000_000)
    assert cost_eur("mistral-large-4-0", usage, 1.0) == pytest.approx(2.8)
    assert cost_eur("mistral-small-latest", usage, 1.0) == pytest.approx(0.75)
    assert cost_eur("inconnu", Usage(tokens_out=1_000_000), 1.0) == pytest.approx(6.0)  # surestimé


# Outils intégrés


def test_fetch_file_only_hapaxio_cloudinary():
    assert allowed_file_url("https://res.cloudinary.com/hpx/image/upload/a.jpg", "hpx")
    assert not allowed_file_url("https://res.cloudinary.com/autre/a.jpg", "hpx")
    assert not allowed_file_url("http://res.cloudinary.com/hpx/a.jpg", "hpx")


async def test_web_fetch_blocks_private_hosts():
    out = await web_fetch("http://169.254.169.254/latest/meta-data")
    assert out.is_error and "privée" in out.content
    out = await web_fetch("file:///etc/passwd")
    assert out.is_error


@respx.mock
async def test_web_fetch_extracts_text():
    respx.get("https://exemple.fr/a").mock(
        return_value=httpx.Response(
            200,
            headers={"content-type": "text/html"},
            html="<html><head><script>x()</script></head><body><p>Bonjour</p></body></html>",
        )
    )
    out = await web_fetch("https://exemple.fr/a", check_host=lambda h: True)
    assert "Bonjour" in out.content and "x()" not in out.content


@respx.mock
async def test_whatsapp_tools():
    respx.get("http://waha:3000/api/default/chats/overview").mock(
        return_value=httpx.Response(200, json=[{"id": "33600000000@c.us"}])
    )
    send = respx.post("http://waha:3000/api/sendText").mock(
        return_value=httpx.Response(201, json={"id": "m1"})
    )
    tools = {t.name: t for t in whatsapp_tools(Waha("http://waha:3000", "k"))}
    assert tools["whatsapp_send_text"].gated and not tools["whatsapp_list_chats"].gated
    out = await tools["whatsapp_list_chats"].call({"limit": 5})
    assert "33600000000@c.us" in out.content
    await tools["whatsapp_send_text"].call({"chat_id": "33600000000@c.us", "text": "ok"})
    assert send.called


@respx.mock
async def test_mistral_web_search_returns_text_and_sources():
    route = respx.post("https://api.mistral.ai/v1/conversations").mock(
        return_value=httpx.Response(
            200,
            json={
                "outputs": [
                    {"type": "tool.execution", "name": "web_search"},
                    {
                        "type": "message.output",
                        "content": [
                            {"type": "text", "text": "L'Espagne a gagné l'Euro 2024"},
                            {
                                "type": "tool_reference",
                                "tool": "web_search",
                                "title": "UEFA",
                                "url": "https://uefa.com/a",
                            },
                            {
                                "type": "tool_reference",
                                "tool": "web_search",
                                "title": "UEFA",
                                "url": "https://uefa.com/a",
                            },
                            {"type": "text", "text": "."},
                        ],
                    },
                ],
                "usage": {"prompt_tokens": 100, "completion_tokens": 20, "connector_tokens": 900},
            },
        )
    )
    costs = []

    async def on_cost(model, usage):
        costs.append((model, usage.tokens_in, usage.tokens_out))

    out = await mistral_web_search("qui a gagné l'euro", "k", "mistral-small-latest", on_cost=on_cost)
    assert not out.is_error and "Espagne" in out.content and out.content.count("https://uefa.com/a") == 1
    sent = route.calls[0].request
    body = __import__("json").loads(sent.content)
    assert body["tools"] == [{"type": "web_search"}] and body["store"] is False
    assert sent.headers["Authorization"] == "Bearer k"
    assert costs == [("mistral-small-latest", 1000, 20)]


@respx.mock
async def test_mistral_web_search_reports_errors():
    respx.post("https://api.mistral.ai/v1/conversations").mock(return_value=httpx.Response(429, text="trop"))
    out = await mistral_web_search("x", "k", "m")
    assert out.is_error and "429" in out.content


def test_builtins_depend_on_configuration():
    assert {t.name for t in builtin_tools({})} == {"web_fetch"}
    assert "web_search" in {t.name for t in builtin_tools({"MISTRAL_API_KEY": "k"})}
    names = {
        t.name
        for t in builtin_tools(
            {
                "AGENT_DATABASE_URL": "postgres://x",
                "CLOUDINARY_CLOUD_NAME": "c",
                "WAHA_URL": "http://w",
                "WAHA_API_KEY": "k",
            }
        )
    }
    assert {"sql", "fetch_file", "whatsapp_send_text"} <= names


# Orchestrateur complet (LLM simulés, graphe simulé)


def _fake_tools(calls: list) -> list[Tool]:
    async def search(args: dict[str, Any]) -> ToolOutput:
        calls.append(("search", args))
        return ToolOutput("3 messages non lus de Camille")

    async def send(args: dict[str, Any]) -> ToolOutput:
        calls.append(("send", args))
        return ToolOutput('{"sent": true}')

    obj = {"type": "object", "properties": {}}
    return [
        Tool("whatsapp_list_chats", "whatsapp", "list_chats", "liste", obj, search),
        Tool("whatsapp_send_text", "whatsapp", "send_text", "envoie", obj, send, gated=True),
    ]


@pytest.fixture
async def make_orch(tmp_path: Path):
    created: list[Orchestrator] = []

    async def make(mistral_script: list, **settings: Any) -> tuple[Orchestrator, dict]:
        s = Settings(state_db=tmp_path / "s.db", mistral_api_key="m", **settings)
        mistral = ScriptedLLM("mistral", mistral_script)
        calls: list = []
        notifier = RecordingNotifier()
        kg = FakeKG()
        orch = Orchestrator(
            s,
            clients=Clients(s, mistral=mistral),
            kg=kg,
            notifier=notifier,
            builtins=_fake_tools(calls),
            connectors=[],
            env={},
        )
        await orch.start()
        created.append(orch)
        return orch, {"mistral": mistral, "calls": calls, "notifier": notifier, "kg": kg}

    yield make
    for o in created:
        await o.stop()


async def _collect(gen) -> list[dict]:
    return [ev async for ev in gen]


async def test_chat_with_tools_and_approval(make_orch):
    orch, d = await make_orch(
        [
            '{"agent": "assistant", "difficulty": "simple"}',  # routeur
            tc("whatsapp_list_chats", limit=5),
            tc("whatsapp_send_text", chat_id="33600000000@c.us", text="Je te rappelle ce soir"),
            "Camille attend une réponse ; j'ai préparé un message, en attente de ta validation.",
        ]
    )
    events = await _collect(orch.chat("réponds à Camille sur whatsapp", "conv1"))
    types = [e["type"] for e in events]
    assert types[0] == "route" and "meta" in types and types[-1] == "done"
    meta = next(e for e in events if e["type"] == "meta")
    assert meta["model"] == "mistral-small" and meta["kg_facts"] == 3
    approval = next(e for e in events if e["type"] == "approval")
    assert d["calls"] == [("search", {"limit": 5})]  # l'envoi n'a PAS été exécuté
    assert d["notifier"].approvals[0]["id"] == approval["id"]
    # Le contexte du graphe est dans le prompt système, balisé comme donnée.
    assert "<kg-context>" in d["mistral"].calls[1]["system"]

    out = await orch.decide(
        approval["id"], "approve", {"chat_id": "33600000000@c.us", "text": "Je t'appelle ce soir"}
    )
    assert out == {"ok": True, "status": "executed", "result": '{"sent": true}'}
    assert d["calls"][-1] == ("send", {"chat_id": "33600000000@c.us", "text": "Je t'appelle ce soir"})
    assert (await orch.decide(approval["id"], "approve"))["ok"] is False  # pas de double exécution

    await asyncio.sleep(0)
    assert any(src.startswith("chat:assistant:conv1") for src, _ in d["kg"].episodes)
    assert [m["role"] for m in await orch.store.history("conv1")] == ["user", "assistant"]


async def test_reject_never_executes(make_orch):
    orch, d = await make_orch([tc("whatsapp_send_text", chat_id="1@c.us", text="x"), "ok"])
    await _collect(orch.chat("@assistant /mistral envoie x", "c2"))
    pending = await orch.store.list_approvals()
    assert (await orch.decide(pending[0]["id"], "reject"))["status"] == "rejected"
    assert d["calls"] == []


async def test_large_failure_falls_back_to_medium(make_orch):
    orch, d = await make_orch([LLMError("Mistral 503 : surchargé", transient=True), "Réponse de Medium."])
    events = await _collect(orch.chat("/large @dev explique", "c3"))
    assert any(e["type"] == "notice" and "mistral-medium prend la main" in e["text"] for e in events)
    assert events[-1]["model"] == "mistral-medium"
    assert [c["model"] for c in d["mistral"].calls] == ["mistral-large-4-0", "mistral-medium-latest"]


async def test_spend_cap_downgrades_large_to_medium(make_orch):
    orch, d = await make_orch(["ok"], mistral_daily_cap_eur=0.01)
    await orch.store.record_spend("mistral", "mistral-large-4-0", "dev", 0.02)
    events = await _collect(orch.chat("/large @dev question", "c4"))
    meta = next(e for e in events if e["type"] == "meta")
    assert meta["model"] == "mistral-medium" and "plafond" in meta["notice"]
    assert d["mistral"].calls[0]["model"] == "mistral-medium-latest"


async def test_spend_alert_at_70_percent(make_orch):
    orch, d = await make_orch([], mistral_monthly_cap_eur=1.0)
    await orch.spend.record("mistral", "mistral-large-4-0", "dev", 0.75)
    await orch.spend.record("mistral", "mistral-large-4-0", "dev", 0.01)
    assert len([t for t in d["notifier"].texts if "Alerte coût" in t]) == 1  # une seule alerte par mois


async def test_web_search_limit_per_run(make_orch, tmp_path):
    orch, d = await make_orch([])
    spec = AgentSpec(
        slug="v1", name="V", role="r", prompt="p", tools=["builtin:web_search"], web_search_limit=1
    )

    async def search(args):
        return ToolOutput("résultat")

    tool = Tool("web_search", "builtin", "web_search", "cherche", {"type": "object"}, search)
    from orchestrator.tools.toolbox import ToolBox

    async with ToolBox(spec, [tool], [], orch.store) as box:
        first, _ = await box.call("web_search", {"query": "a"})
        second, _ = await box.call("web_search", {"query": "b"})
    assert not first.is_error and second.is_error and "Limite" in second.content


async def test_max_turns_stops_loop(make_orch):
    orch, d = await make_orch([tc("whatsapp_list_chats")] * 6)
    events = await _collect(orch.chat("@assistant /mistral boucle", "c5"))
    assert "Nombre maximal d'étapes" in "".join(e.get("text", "") for e in events if e["type"] == "text")


async def test_scheduled_run_wraps_nothing_and_logs_episode(make_orch):
    orch, d = await make_orch(["Mission faite : 2 tâches créées."])
    res = await orch.run_scheduled("sport")
    assert res.text.startswith("Mission faite")
    first = d["mistral"].calls[0]["messages"][0]["content"]
    assert first.startswith("Exécution planifiée")
    assert d["kg"].episodes[-1][0] == "agent:sport"
    inbox = await orch.store.messages("inbox")
    assert inbox[-1]["agent"] == "sport" and "Mission faite" in inbox[-1]["content"]
    assert (
        d["notifier"].items[-1]["kind"] == "agent"
        and d["notifier"].items[-1]["url"] == "/?conversation=inbox"
    )


async def test_scheduled_failure_notifies(make_orch):
    orch, d = await make_orch([LLMError("Mistral 500")] * 3)
    res = await orch.run_scheduled("sport")
    assert res.error and d["notifier"].items[-1]["title"].endswith("échec")


async def test_morning_brief_goes_to_inbox(make_orch):
    orch, d = await make_orch([], brief_live=False)
    from datetime import datetime
    from zoneinfo import ZoneInfo

    day = datetime.now(ZoneInfo("Europe/Paris")).strftime("%Y-%m-%d")
    d["kg"].summaries[f"brief:{day}"] = {
        "found": True,
        "scope": f"brief:{day}",
        "text": "3 priorités aujourd'hui.",
    }
    assert await orch.send_brief() is True
    assert d["notifier"].items[-1]["kind"] == "brief"
    assert (await orch.store.conversations())[0]["id"] == "inbox"
    assert "3 priorités" in (await orch.store.messages("inbox"))[-1]["content"]
    d["kg"].summaries.clear()
    assert await orch.send_brief() is False


async def test_live_brief_uses_assistant_and_adds_footer(make_orch):
    orch, d = await make_orch(["Agenda : rien. Mails : un devis à valider."], brief_live=True)
    await orch.store.create_approval("assistant", "whatsapp", "send_text", {"text": "x"}, "résumé")
    assert await orch.send_brief() is True  # même sans synthèse de la nuit
    text = (await orch.store.messages("inbox"))[-1]["content"]
    assert "un devis à valider" in text and "Validations en attente : 1" in text and "Mistral :" in text
    assert d["notifier"].items[-1]["kind"] == "brief"
    prompt = d["mistral"].calls[0]["messages"][0]["content"]
    assert "Agenda" in prompt and "n'envoie rien" in prompt


async def test_live_brief_failure_falls_back_to_graph_summary(make_orch):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    orch, d = await make_orch([LLMError("Mistral 500")] * 3, brief_live=True)
    day = datetime.now(ZoneInfo("Europe/Paris")).strftime("%Y-%m-%d")
    d["kg"].summaries[f"brief:{day}"] = {"found": True, "scope": f"brief:{day}", "text": "Priorité : DRIPA."}
    assert await orch.send_brief() is True
    assert "Priorité : DRIPA." in (await orch.store.messages("inbox"))[-1]["content"]


async def test_unknown_tool_and_bad_json_are_reported(make_orch):
    orch, d = await make_orch([tc("outil_fantome"), "fini"])
    events = await _collect(orch.chat("@assistant /mistral test", "c6"))
    assert any(e["type"] == "tool" and e["status"] == "error" for e in events)
