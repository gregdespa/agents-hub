"""Routes de l'extension Chrome Autofill : jeton dédié, profil, candidatures, « Ask Mistral »."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from orchestrator.api import create_app
from orchestrator.config import Settings
from orchestrator.llm.registry import Clients
from orchestrator.service import Orchestrator

from .fakes import FakeKG, RecordingNotifier, ScriptedLLM

H = {"Authorization": "Bearer " + "x" * 40}


@pytest.fixture
def ext(tmp_path: Path):
    def make(script: list, **settings):
        s = Settings(
            state_db=tmp_path / "ext.db",
            mistral_api_key="m",
            orchestrator_token="t" * 40,
            extension_token="x" * 40,
            **settings,
        )
        mistral = ScriptedLLM("mistral", script)
        kg = FakeKG(context="- Grégoire : stage de data engineering chez ShakeUp (2026)")
        orch = Orchestrator(
            s,
            clients=Clients(s, mistral=mistral),
            kg=kg,
            notifier=RecordingNotifier(),
            builtins=[],
            connectors=[],
            env={},
        )
        return TestClient(create_app(s, orch)), mistral, kg, orch

    return make


def test_extension_token_is_separate(ext):
    client, *_ = ext([])
    with client:
        assert client.get("/extension/profile").status_code == 401
        # Le token de l'orchestrateur n'ouvre pas les routes de l'extension, et inversement.
        assert (
            client.get("/extension/profile", headers={"Authorization": "Bearer " + "t" * 40}).status_code
            == 401
        )
        assert client.get("/agents", headers=H).status_code == 401
        assert client.get("/extension/profile", headers=H).json() == {"profile": {}}


def test_extension_disabled_without_token(tmp_path):
    s = Settings(state_db=tmp_path / "n.db", orchestrator_token="t" * 40)
    orch = Orchestrator(s, kg=FakeKG(), notifier=RecordingNotifier(), builtins=[], connectors=[], env={})
    with TestClient(create_app(s, orch)) as client:
        assert client.get("/extension/profile", headers=H).status_code == 503


def test_profile_roundtrip(ext):
    client, *_ = ext([])
    profile = {
        "first_name": "Grégoire",
        "about_me": "Étudiant",
        "custom": [{"keyword": "why", "answer": "Parce que"}],
    }
    with client:
        assert client.put("/extension/profile", json={"profile": profile}, headers=H).json() == {"ok": True}
        assert client.get("/extension/profile", headers=H).json()["profile"] == profile
        bad = {"profile": {"x": {"nested": 1}}}
        assert client.put("/extension/profile", json=bad, headers=H).status_code == 400


def test_applications_never_downgrade_and_reach_the_graph(ext):
    client, _, kg, _ = ext([])
    app = {
        "url": "https://jobs.lever.co/acme/1",
        "company": "Acme",
        "job_title": "Stage data",
        "ats": "lever",
    }
    with client:
        client.post("/extension/applications", json={**app, "status": "applying"}, headers=H)
        client.post("/extension/applications", json={**app, "status": "applied"}, headers=H)
        client.post("/extension/applications", json={**app, "status": "applying"}, headers=H)
        rows = client.get("/extension/applications", headers=H).json()
    assert [r["status"] for r in rows] == ["applied"]
    assert [e[0] for e in kg.episodes] == ["extension", "extension"]
    assert "envoyée" in kg.episodes[-1][1]


def test_ask_uses_profile_and_graph_and_counts_spend(ext):
    client, mistral, _, orch = ext(["« J'ai fait un stage de data engineering chez ShakeUp. »"])
    with client:
        client.put("/extension/profile", json={"profile": {"about_me": "Étudiant IMT"}}, headers=H)
        r = client.post(
            "/extension/ask",
            json={"question": "Describe your experience", "max_length": 30, "page": {"company": "Acme"}},
            headers=H,
        ).json()
        usage = client.get("/usage", headers={"Authorization": "Bearer " + "t" * 40}).json()
    assert r == {"answer": "J'ai fait un stage de data eng", "need_info": None}
    system = mistral.calls[0]["system"]
    assert "Étudiant IMT" in system and "ShakeUp (2026)" in system and "30 caractères" in system
    assert mistral.calls[0]["model"] == "mistral-large-4-0"
    assert usage["today_eur"] > 0


def test_ask_need_info(ext):
    client, *_ = ext(["NEED_INFO: Quelle est ta date de disponibilité ?"])
    with client:
        r = client.post("/extension/ask", json={"question": "Start date?"}, headers=H).json()
    assert r == {"answer": "", "need_info": "Quelle est ta date de disponibilité ?"}
