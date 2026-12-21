"""Notifications dans l'app : stockage, Web Push (pywebpush simulé), routes de l'API et conversations."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from orchestrator.api import create_app
from orchestrator.config import Settings
from orchestrator.llm.registry import Clients
from orchestrator.notify import Notifier
from orchestrator.service import Orchestrator
from orchestrator.store import INBOX, Store

from .fakes import FakeKG, ScriptedLLM, tc

SUB_A = {"endpoint": "https://push.example.com/a", "keys": {"p256dh": "p" * 40, "auth": "a" * 16}}
SUB_B = {"endpoint": "https://push.example.com/b", "keys": {"p256dh": "q" * 40, "auth": "b" * 16}}


class Gone(Exception):
    def __init__(self, status: int):
        super().__init__(f"push {status}")
        self.response = type("R", (), {"status_code": status})()


class FakeSender:
    def __init__(self, fail: dict[str, int] | None = None):
        self.sent: list[dict] = []
        self.fail = fail or {}

    def __call__(self, *, subscription_info, data, vapid_private_key, vapid_claims, ttl):
        if subscription_info["endpoint"] in self.fail:
            raise Gone(self.fail[subscription_info["endpoint"]])
        self.sent.append({"endpoint": subscription_info["endpoint"], "data": data, "claims": vapid_claims})


@pytest.fixture
async def store(tmp_path: Path):
    s = await Store(tmp_path / "n.db").open()
    yield s
    await s.close()


async def test_notify_stores_and_pushes_and_drops_expired(store):
    await store.add_subscription(SUB_A)
    await store.add_subscription(SUB_B)
    sender = FakeSender(fail={SUB_B["endpoint"]: 410})
    n = Notifier(store, "pub", "priv", "mailto:moi@example.com", sender=sender)
    item = await n.notify("approval", "Validation demandée", "whatsapp:send_text — ok ?", "/?approval=abc")
    assert item["id"] and (await store.unread_notifications()) == 1
    assert [s["endpoint"] for s in sender.sent] == [SUB_A["endpoint"]]
    assert '"url": "/?approval=abc"' in sender.sent[0]["data"] and sender.sent[0]["claims"]["sub"].startswith(
        "mailto:"
    )
    assert [s["endpoint"] for s in await store.subscriptions()] == [SUB_A["endpoint"]]  # 410 supprimé


async def test_push_error_other_than_gone_keeps_subscription(store):
    await store.add_subscription(SUB_A)
    n = Notifier(store, "pub", "priv", sender=FakeSender(fail={SUB_A["endpoint"]: 500}))
    assert await n.push({"title": "x"}) == 0
    assert len(await store.subscriptions()) == 1


async def test_without_vapid_keys_notifications_are_only_stored(store):
    sender = FakeSender()
    await store.add_subscription(SUB_A)
    n = Notifier(store, sender=sender)
    await n.text("Alerte coût", "70 %")
    assert not n.push_enabled and sender.sent == []
    items = await store.list_notifications()
    assert items[0]["kind"] == "cost" and items[0]["url"] == "/?view=usage"
    assert (
        await store.mark_notifications_read([items[0]["id"]]) == 1 and await store.unread_notifications() == 0
    )


async def test_conversations_list_inbox_first(store):
    await store.add_message("web-1", "user", "salut", "assistant")
    await store.add_message("scheduled:sport", "assistant", "interne", "sport")
    await store.add_message(INBOX, "assistant", "Brief du jour", "brief")
    await store.add_message("web-2", "user", "question", "dev")
    convs = await store.conversations()
    assert [c["id"] for c in convs] == [INBOX, "web-2", "web-1"]
    assert convs[0]["preview"] == "Brief du jour"


@pytest.fixture
def app_with_push(tmp_path: Path):
    s = Settings(
        state_db=tmp_path / "api.db",
        mistral_api_key="m",
        orchestrator_token="t" * 40,
        vapid_public_key="BPUB",
        vapid_private_key="priv",
    )
    sender = FakeSender()
    mistral = ScriptedLLM(
        "mistral", [tc("whatsapp_send_text", chat_id="1@c.us", text="Salut"), "En attente."]
    )
    orch = Orchestrator(
        s,
        clients=Clients(s, mistral=mistral),
        kg=FakeKG(),
        builtins=None,
        connectors=[],
        env={"WAHA_URL": "http://waha:3000", "WAHA_API_KEY": "k"},
    )
    with TestClient(create_app(s, orch)) as client:
        orch.notifier._sender = sender
        yield client, orch, sender


def test_push_and_notification_routes(app_with_push):
    client, orch, sender = app_with_push
    h = {"Authorization": "Bearer " + "t" * 40}
    assert client.get("/notifications").status_code == 401
    assert client.get("/push/vapid-public-key", headers=h).json() == {"key": "BPUB", "enabled": True}
    assert client.post("/push/subscribe", json={"endpoint": "http://pas-https"}, headers=h).status_code == 422
    assert client.post("/push/subscribe", json=SUB_A, headers=h).json() == {"ok": True}

    # Une action soumise à validation crée une notification poussée vers l'appareil abonné.
    with client.stream(
        "POST", "/chat", json={"text": "@assistant /mistral écris à Léa", "conversation": "web-9"}, headers=h
    ) as r:
        body = "".join(r.iter_text())
    assert '"type": "approval"' in body
    data = client.get("/notifications", headers=h).json()
    assert data["unread"] == 1 and data["items"][0]["kind"] == "approval"
    approval_id = data["items"][0]["url"].split("=")[1]
    assert client.get(f"/approvals/{approval_id}", headers=h).json()["arguments"]["text"] == "Salut"
    assert len(sender.sent) == 1 and "Validation demandée" in sender.sent[0]["data"]
    # La notification porte les boutons Valider / Refuser et l'identifiant de la demande.
    assert f'"approval": "{approval_id}"' in sender.sent[0]["data"]
    assert '"action": "approve"' in sender.sent[0]["data"] and '"action": "reject"' in sender.sent[0]["data"]

    assert client.post("/notifications/read", json={}, headers=h).json()["updated"] == 1
    assert client.get("/notifications", headers=h).json()["unread"] == 0
    convs = client.get("/conversations", headers=h).json()
    assert convs[0]["id"] == "inbox" and convs[1]["id"] == "web-9"
    msgs = client.get("/conversations/web-9/messages", headers=h).json()
    assert [m["role"] for m in msgs] == ["user", "assistant"]
    assert client.post("/push/unsubscribe", json={"endpoint": SUB_A["endpoint"]}, headers=h).json() == {
        "ok": True
    }
