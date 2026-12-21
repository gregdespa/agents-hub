"""Comptes mail et agenda : passerelle Google (Apps Script) et Outlook (Graph), plusieurs comptes, validation."""

import json
from pathlib import Path

import httpx
import respx
from fastapi.testclient import TestClient

from orchestrator.api import create_app
from orchestrator.config import Settings
from orchestrator.llm.registry import Clients
from orchestrator.mail import GRAPH, MS_AUTHORITY, google_script
from orchestrator.service import Orchestrator

from .fakes import FakeKG, ScriptedLLM, tc

H = {"Authorization": "Bearer " + "t" * 40}
G1 = "https://script.google.com/macros/s/AAA/exec"
G2 = "https://script.google.com/macros/s/BBB/exec"


def gateway(email: str, calls: list):
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        calls.append(body)
        if body["token"] != "x" * 30:
            return httpx.Response(200, json={"ok": False, "error": "refusé"})
        action = body["action"]
        if action == "ping":
            return httpx.Response(200, json={"ok": True, "email": email})
        if action == "search":
            return httpx.Response(200, json={"ok": True, "items": [{"id": f"m-{email}", "subject": "Devis"}]})
        if action == "send":
            return httpx.Response(200, json={"ok": True, "id": "envoyé"})
        return httpx.Response(200, json={"ok": True, "id": "d1", "items": []})

    return handler


def make(tmp_path: Path, script: list):
    s = Settings(state_db=tmp_path / "s.db", orchestrator_token="t" * 40)
    orch = Orchestrator(
        s,
        clients=Clients(s, mistral=ScriptedLLM("mistral", script)),
        kg=FakeKG(),
        builtins=[],
        connectors=[],
        env={},
    )
    return orch, TestClient(create_app(s, orch))


def test_script_template_gets_token_and_has_no_delete():
    src = google_script("abc123")
    assert 'const TOKEN = "abc123";' in src and "__TOKEN__" not in src
    assert "delete" not in src.lower() and "moveToTrash" not in src


@respx.mock
def test_two_google_accounts_search_all_and_send_is_gated(tmp_path: Path):
    calls: list = []
    respx.post(G1).mock(side_effect=gateway("perso@gmail.com", calls))
    respx.post(G2).mock(side_effect=gateway("ecole@gmail.com", calls))
    orch, app = make(
        tmp_path,
        [
            '{"agent": "assistant", "difficulty": "simple"}',
            tc("mail_search", query="devis"),
            tc("mail_send", account="ecole@gmail.com", to="prof@x.fr", subject="TP", body="Voici mon TP"),
            "J'ai trouvé deux mails et préparé l'envoi, en attente de ta validation.",
        ],
    )
    with app as c:
        script = c.post("/mail/google/script", headers=H).json()
        assert script["token"] in script["script"]
        assert (
            c.post(
                "/mail/google", json={"url": "https://evil.example/exec", "token": "x" * 30}, headers=H
            ).status_code
            == 422
        )
        assert (
            c.post("/mail/google", json={"url": G1, "token": "y" * 30}, headers=H).status_code == 422
        )  # refusé
        assert (
            c.post("/mail/google", json={"label": "Perso", "url": G1, "token": "x" * 30}, headers=H).json()[
                "email"
            ]
            == "perso@gmail.com"
        )
        assert c.post("/mail/google", json={"url": G2, "token": "x" * 30}, headers=H).status_code == 200
        accounts = c.get("/mail/accounts", headers=H).json()
        assert [a["label"] for a in accounts] == ["Perso", "ecole@gmail.com"]
        assert "token" not in json.dumps(accounts) and "script.google" not in json.dumps(accounts)
        assert any(t.name == "mail_send" and t.gated for t in orch.builtins)

        with c.stream(
            "POST", "/chat", json={"text": "@assistant cherche devis", "conversation": "m1"}, headers=H
        ) as r:
            body = "".join(r.iter_text())
        assert '"type": "approval"' in body
        searched = [x for x in calls if x["action"] == "search"]
        assert len(searched) == 2  # les deux comptes
        assert not [x for x in calls if x["action"] == "send"]  # rien n'est parti

        approval = c.get("/approvals", headers=H).json()[0]
        assert approval["connector"] == "mail" and approval["tool"] == "send"
        out = c.post(f"/approvals/{approval['id']}", json={"decision": "approve"}, headers=H).json()
        assert out["ok"] and out["status"] == "executed"
        sent = [x for x in calls if x["action"] == "send"]
        assert len(sent) == 1 and sent[0]["params"]["to"] == "prof@x.fr"
        assert respx.calls[-1].request.url == G2  # bon compte

        aid = accounts[0]["id"]
        assert c.delete(f"/mail/accounts/{aid}", headers=H).json() == {"ok": True}
        assert len(c.get("/mail/accounts", headers=H).json()) == 1


@respx.mock
def test_outlook_device_flow_and_graph_calls(tmp_path: Path):
    respx.post(f"{MS_AUTHORITY}/devicecode").mock(
        return_value=httpx.Response(
            200,
            json={
                "device_code": "dc",
                "user_code": "ABCD-EFGH",
                "verification_uri": "https://microsoft.com/devicelogin",
                "interval": 0,
                "expires_in": 60,
            },
        )
    )
    tokens = iter(
        [
            httpx.Response(400, json={"error": "authorization_pending"}),
            httpx.Response(200, json={"access_token": "at1", "refresh_token": "rt1", "expires_in": 3600}),
            httpx.Response(200, json={"access_token": "at2", "refresh_token": "rt2", "expires_in": 3600}),
        ]
    )
    respx.post(f"{MS_AUTHORITY}/token").mock(side_effect=lambda req: next(tokens))
    respx.get(f"{GRAPH}/me").mock(return_value=httpx.Response(200, json={"mail": "greg@outlook.fr"}))
    inbox = respx.get(f"{GRAPH}/me/mailFolders/inbox/messages").mock(
        return_value=httpx.Response(
            200,
            json={
                "value": [
                    {
                        "id": "o1",
                        "subject": "Salut",
                        "isRead": False,
                        "from": {"emailAddress": {"name": "Léa", "address": "lea@x.fr"}},
                    }
                ]
            },
        )
    )
    orch, app = make(tmp_path, [])
    with app as c:
        assert c.post("/mail/outlook/start", json={}, headers=H).status_code == 422  # pas d'app Microsoft
        c.put("/integrations/outlook", json={"values": {"OUTLOOK_CLIENT_ID": "cid-123"}}, headers=H)
        start = c.post("/mail/outlook/start", json={"label": "Outlook école"}, headers=H).json()
        assert start["user_code"] == "ABCD-EFGH"
        import time

        for _ in range(50):
            status = c.get(f"/mail/outlook/pending/{start['id']}", headers=H).json()
            if status["status"] != "pending":
                break
            time.sleep(0.05)
        assert status == {"status": "done", "email": "greg@outlook.fr", "label": "Outlook école"}
        assert orch.mail.one("outlook école").email == "greg@outlook.fr"
        tool = next(t for t in orch.builtins if t.name == "mail_search")
        out = c.portal.call(tool.call, {"account": "Outlook école"})
        data = json.loads(out.content)
        assert data[0]["messages"][0]["from"] == "Léa <lea@x.fr>" and data[0]["messages"][0]["unread"] is True
        assert inbox.calls[0].request.headers["authorization"] == "Bearer at2"
        stored = c.portal.call(_config, orch)
        assert stored["refresh_token"] == "rt2"  # jeton renouvelé et enregistré


async def _config(orch):
    rows = await orch.store.mail_accounts()
    return json.loads(rows[0]["config"])
