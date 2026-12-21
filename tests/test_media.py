"""Dictée vocale (Voxtral) et lecture de PDF (OCR) : appels HTTP simulés avec respx."""

from pathlib import Path

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from orchestrator.api import create_app
from orchestrator.config import Settings
from orchestrator.llm.registry import Clients
from orchestrator.service import Orchestrator

from .fakes import FakeKG, ScriptedLLM

BASE = "https://api.mistral.ai/v1"
H = {"Authorization": "Bearer " + "t" * 40}


@pytest.fixture
def client(tmp_path: Path):
    s = Settings(state_db=tmp_path / "s.db", mistral_api_key="m", orchestrator_token="t" * 40)
    orch = Orchestrator(
        s,
        clients=Clients(s, mistral=ScriptedLLM("mistral", [])),
        kg=FakeKG(),
        builtins=[],
        connectors=[],
        env={},
    )
    with TestClient(create_app(s, orch)) as c:
        yield c, orch


@respx.mock
def test_transcribe_returns_text_and_records_cost(client):
    c, orch = client
    route = respx.post(f"{BASE}/audio/transcriptions").mock(
        return_value=httpx.Response(
            200, json={"text": " Bonjour Léa ", "usage": {"prompt_audio_seconds": 30}}
        )
    )
    r = c.post("/transcribe", content=b"x" * 3000, headers={**H, "Content-Type": "audio/webm;codecs=opus"})
    assert r.status_code == 200 and r.json() == {"text": "Bonjour Léa"}
    sent = route.calls[0].request
    assert sent.headers["authorization"] == "Bearer m" and b"voxtral-mini-latest" in sent.content
    assert b'name="language"' in sent.content
    day = c.get("/usage", headers=H).json()["today_eur"]
    assert 0 < day < 0.01


def test_transcribe_rejects_bad_input(client):
    c, _ = client
    assert c.post("/transcribe", content=b"", headers={**H, "Content-Type": "audio/webm"}).status_code == 400
    assert c.post("/transcribe", content=b"x", headers={**H, "Content-Type": "text/plain"}).status_code == 502
    assert c.post("/transcribe", content=b"x", headers={"Content-Type": "audio/webm"}).status_code == 401


@respx.mock
def test_extract_pdf(client):
    c, _ = client
    route = respx.post(f"{BASE}/ocr").mock(
        return_value=httpx.Response(
            200, json={"pages": [{"markdown": "# Devis"}, {"markdown": "Total : 400 €"}]}
        )
    )
    r = c.post("/extract", content=b"%PDF-1.4 fake", headers={**H, "Content-Type": "application/pdf"})
    assert r.json() == {"text": "# Devis\n\nTotal : 400 €", "truncated": False}
    body = route.calls[0].request.content
    assert b"mistral-ocr-latest" in body and b"data:application/pdf;base64," in body
    assert c.post("/extract", content=b"x", headers={**H, "Content-Type": "image/png"}).status_code == 400


@respx.mock
def test_upstream_errors_become_502(client):
    c, _ = client
    respx.post(f"{BASE}/ocr").mock(return_value=httpx.Response(500, text="boom"))
    r = c.post("/extract", content=b"%PDF", headers={**H, "Content-Type": "application/pdf"})
    assert r.status_code == 502 and "OCR 500" in r.json()["detail"]


def test_brief_run_is_accepted(client):
    c, _ = client
    assert c.post("/brief/run", headers=H).status_code == 202


def test_integrations_save_never_leak_and_reload(tmp_path: Path):
    s = Settings(state_db=tmp_path / "s.db", orchestrator_token="t" * 40)
    orch = Orchestrator(
        s, clients=Clients(s, mistral=ScriptedLLM("mistral", [])), kg=FakeKG(), builtins=[], env={}
    )
    with TestClient(create_app(s, orch)) as c:
        _check_integrations(c, orch)


def _check_integrations(c, orch):
    r = c.get("/integrations", headers=H).json()
    assert {i["id"] for i in r} >= {"mistral", "postzen", "composio", "github", "whatsapp"}
    postzen = next(i for i in r if i["id"] == "postzen")
    assert postzen["configured"] is False and postzen["active"] is False

    key = "pzn_live_" + "x" * 30
    saved = c.put("/integrations/postzen", json={"values": {"POSTZEN_API_KEY": key}}, headers=H).json()
    assert saved["configured"] is True and saved["active"] is True
    assert key not in str(saved) and saved["fields"][0]["value"].endswith(key[-4:])
    assert orch.env["POSTZEN_API_KEY"] == key
    assert any(c_.name == "postzen" for c_ in orch.connectors)  # rechargé sans redémarrage

    # un champ vide garde la valeur ; une variable étrangère est refusée
    c.put("/integrations/postzen", json={"values": {"POSTZEN_API_KEY": " "}}, headers=H)
    assert orch.env["POSTZEN_API_KEY"] == key
    assert c.put("/integrations/postzen", json={"values": {"PATH": "x"}}, headers=H).status_code == 422
    assert c.put("/integrations/nope", json={"values": {}}, headers=H).status_code == 404
    assert c.get("/integrations").status_code == 401

    cleared = c.delete("/integrations/postzen", headers=H).json()
    assert cleared["configured"] is False and "POSTZEN_API_KEY" not in orch.env


def test_integrations_survive_restart(tmp_path: Path):
    s = Settings(state_db=tmp_path / "s.db", mistral_api_key="", orchestrator_token="t" * 40)

    def make():
        orch = Orchestrator(
            s,
            clients=Clients(s, mistral=ScriptedLLM("mistral", [])),
            kg=FakeKG(),
            builtins=[],
            connectors=[],
            env={},
        )
        return orch, TestClient(create_app(s, orch))

    orch, app = make()
    with app as c:
        c.put("/integrations/github", json={"values": {"GITHUB_PAT": "github_pat_" + "a" * 20}}, headers=H)
    orch2, app2 = make()
    with app2 as c:
        assert orch2.env["GITHUB_PAT"].startswith("github_pat_")
        mistral = c.put("/integrations/mistral", json={"values": {"MISTRAL_API_KEY": "k" * 12}}, headers=H)
        assert mistral.json()["configured"] is True and orch2.s.mistral_api_key == "k" * 12


@respx.mock
def test_integration_test_mistral(client):
    c, _ = client
    respx.get(f"{BASE}/models").mock(return_value=httpx.Response(401))
    c.put("/integrations/mistral", json={"values": {"MISTRAL_API_KEY": "bad-key-0000"}}, headers=H)
    r = c.post("/integrations/mistral/test", headers=H).json()
    assert r["ok"] is False and "401" in r["detail"]
    assert c.post("/integrations/github/test", headers=H).json()["ok"] is False  # clé manquante
