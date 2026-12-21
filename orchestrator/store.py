"""État de l'orchestrateur (SQLite) : dépenses, validations, conversations, notifications et abonnements push."""

import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import aiosqlite

SCHEMA = """
create table if not exists spend (
  id integer primary key autoincrement,
  ts text not null,
  day text not null,          -- date à Paris (AAAA-MM-JJ)
  month text not null,        -- AAAA-MM
  provider text not null,
  model text not null,
  agent text not null,
  cost_eur real not null
);
create index if not exists spend_day on spend(provider, day);
create index if not exists spend_month on spend(provider, month);

create table if not exists approvals (
  id text primary key,
  created_at text not null,
  agent text not null,
  connector text not null,
  tool text not null,
  arguments text not null,     -- JSON exact qui sera exécuté après validation
  summary text not null,       -- ce que l'agent dit vouloir faire
  status text not null default 'pending',  -- pending, approved, rejected, executed, failed
  decided_at text,
  result text
);
create index if not exists approvals_status on approvals(status, created_at);

create table if not exists messages (
  id integer primary key autoincrement,
  conversation text not null,
  ts text not null,
  role text not null,
  agent text,
  content text not null
);
create index if not exists messages_conv on messages(conversation, id);

create table if not exists alerts (
  key text primary key,
  ts text not null
);

create table if not exists notifications (
  id integer primary key autoincrement,
  kind text not null,          -- approval, agent, brief, cost
  title text not null,
  body text not null,
  url text not null,           -- lien ouvert au clic (dans l'app)
  created_at text not null,
  read integer not null default 0
);
create index if not exists notifications_read on notifications(read, id);

create table if not exists secrets (
  name text primary key,
  value text not null,
  updated_at text not null
);

create table if not exists mail_accounts (
  id text primary key,
  kind text not null,          -- google | outlook
  label text not null,
  email text not null,
  config text not null,        -- JSON secret : URL et jeton de la passerelle, ou jeton de renouvellement Outlook
  created_at text not null
);

create table if not exists kv (
  key text primary key,
  value text not null,         -- JSON
  updated_at text not null
);

create table if not exists applications (
  url text primary key,        -- candidature repérée par l'extension Autofill
  company text not null,
  title text not null,
  ats text not null,
  status text not null,        -- applying, applied
  created_at text not null,
  updated_at text not null
);

create table if not exists push_subscriptions (
  endpoint text primary key,
  subscription text not null,  -- JSON de PushSubscription (endpoint, keys.p256dh, keys.auth)
  created_at text not null
);
"""

INBOX = "inbox"  # conversation « Boîte de réception » : résultats planifiés et brief du matin


def _now() -> str:
    return datetime.now(UTC).isoformat()


class Store:
    def __init__(self, path: Path, tz: str = "Europe/Paris"):
        self.path = path
        self.tz = ZoneInfo(tz)
        self._db: aiosqlite.Connection | None = None

    async def open(self) -> "Store":
        if str(self.path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self._db = await aiosqlite.connect(self.path)
        self._db.row_factory = aiosqlite.Row
        await self._db.executescript(SCHEMA)
        await self._db.commit()
        return self

    async def close(self) -> None:
        if self._db:
            await self._db.close()

    @property
    def db(self) -> aiosqlite.Connection:
        assert self._db is not None, "Store.open() non appelé"
        return self._db

    def _local(self, now: datetime | None = None) -> datetime:
        return (now or datetime.now(UTC)).astimezone(self.tz)

    # Dépenses
    async def record_spend(
        self, provider: str, model: str, agent: str, cost_eur: float, now: datetime | None = None
    ) -> None:
        local = self._local(now)
        await self.db.execute(
            "insert into spend (ts, day, month, provider, model, agent, cost_eur) values (?, ?, ?, ?, ?, ?, ?)",
            (_now(), local.strftime("%Y-%m-%d"), local.strftime("%Y-%m"), provider, model, agent, cost_eur),
        )
        await self.db.commit()

    async def spent(self, provider: str, period: str, now: datetime | None = None) -> float:
        local = self._local(now)
        col, value = (
            ("day", local.strftime("%Y-%m-%d")) if period == "day" else ("month", local.strftime("%Y-%m"))
        )
        async with self.db.execute(
            f"select coalesce(sum(cost_eur), 0) from spend where provider = ? and {col} = ?",
            (provider, value),
        ) as cur:
            return float((await cur.fetchone())[0])

    async def spend_by_day(self, days: int = 30) -> list[dict[str, Any]]:
        since = (self._local() - timedelta(days=days)).strftime("%Y-%m-%d")
        async with self.db.execute(
            "select day, provider, round(sum(cost_eur), 4) as cost_eur, count(*) as calls from spend "
            "where day >= ? group by day, provider order by day",
            (since,),
        ) as cur:
            return [dict(r) for r in await cur.fetchall()]

    # Alertes (une seule fois par clé)
    async def alert_once(self, key: str) -> bool:
        try:
            await self.db.execute("insert into alerts (key, ts) values (?, ?)", (key, _now()))
            await self.db.commit()
            return True
        except aiosqlite.IntegrityError:
            return False

    # Validations
    async def create_approval(
        self, agent: str, connector: str, tool: str, arguments: dict[str, Any], summary: str
    ) -> str:
        approval_id = uuid.uuid4().hex[:12]
        await self.db.execute(
            "insert into approvals (id, created_at, agent, connector, tool, arguments, summary) values (?, ?, ?, ?, ?, ?, ?)",
            (
                approval_id,
                _now(),
                agent,
                connector,
                tool,
                json.dumps(arguments, ensure_ascii=False),
                summary[:2000],
            ),
        )
        await self.db.commit()
        return approval_id

    async def get_approval(self, approval_id: str) -> dict[str, Any] | None:
        async with self.db.execute("select * from approvals where id = ?", (approval_id,)) as cur:
            row = await cur.fetchone()
        if not row:
            return None
        out = dict(row)
        out["arguments"] = json.loads(out["arguments"])
        return out

    async def list_approvals(self, status: str | None = "pending", limit: int = 50) -> list[dict[str, Any]]:
        q, params = "select * from approvals", []
        if status:
            q += " where status = ?"
            params.append(status)
        q += " order by created_at desc limit ?"
        params.append(limit)
        async with self.db.execute(q, params) as cur:
            rows = [dict(r) for r in await cur.fetchall()]
        for r in rows:
            r["arguments"] = json.loads(r["arguments"])
        return rows

    async def decide_approval(self, approval_id: str, status: str) -> bool:
        """Passe une validation de pending à approved ou rejected (une seule fois)."""
        cur = await self.db.execute(
            "update approvals set status = ?, decided_at = ? where id = ? and status = 'pending'",
            (status, _now(), approval_id),
        )
        await self.db.commit()
        return cur.rowcount == 1

    async def finish_approval(self, approval_id: str, status: str, result: str) -> None:
        await self.db.execute(
            "update approvals set status = ?, result = ? where id = ?", (status, result[:4000], approval_id)
        )
        await self.db.commit()

    async def update_approval_arguments(self, approval_id: str, arguments: dict[str, Any]) -> bool:
        cur = await self.db.execute(
            "update approvals set arguments = ? where id = ? and status = 'pending'",
            (json.dumps(arguments, ensure_ascii=False), approval_id),
        )
        await self.db.commit()
        return cur.rowcount == 1

    # Conversations
    async def add_message(self, conversation: str, role: str, content: str, agent: str | None = None) -> None:
        await self.db.execute(
            "insert into messages (conversation, ts, role, agent, content) values (?, ?, ?, ?, ?)",
            (conversation, _now(), role, agent, content),
        )
        await self.db.commit()

    async def history(self, conversation: str, limit: int = 10) -> list[dict[str, Any]]:
        async with self.db.execute(
            "select role, agent, content from messages where conversation = ? order by id desc limit ?",
            (conversation, limit),
        ) as cur:
            rows = [dict(r) for r in await cur.fetchall()]
        return list(reversed(rows))

    async def conversations(self, limit: int = 30) -> list[dict[str, Any]]:
        """Conversations récentes, la Boîte de réception toujours en tête."""
        async with self.db.execute(
            "select m.conversation, m.ts, m.agent, m.content, c.n from messages m "
            "join (select conversation, max(id) as last, count(*) as n from messages group by conversation) c "
            "on m.id = c.last order by m.id desc limit ?",
            (limit,),
        ) as cur:
            rows = [dict(r) for r in await cur.fetchall()]
        items = [
            {
                "id": r["conversation"],
                "updated_at": r["ts"],
                "agent": r["agent"],
                "preview": r["content"][:140],
                "messages": r["n"],
            }
            for r in rows
            if r["conversation"] != INBOX and not r["conversation"].startswith("scheduled:")
        ]
        inbox = next((r for r in rows if r["conversation"] == INBOX), None)
        head = {
            "id": INBOX,
            "updated_at": inbox["ts"] if inbox else None,
            "agent": inbox["agent"] if inbox else None,
            "preview": inbox["content"][:140] if inbox else "",
            "messages": inbox["n"] if inbox else 0,
        }
        return [head, *items]

    async def messages(self, conversation: str, limit: int = 100) -> list[dict[str, Any]]:
        async with self.db.execute(
            "select id, ts, role, agent, content from messages where conversation = ? order by id desc limit ?",
            (conversation, limit),
        ) as cur:
            rows = [dict(r) for r in await cur.fetchall()]
        return list(reversed(rows))

    # Notifications
    async def add_notification(self, kind: str, title: str, body: str, url: str) -> dict[str, Any]:
        created = _now()
        cur = await self.db.execute(
            "insert into notifications (kind, title, body, url, created_at) values (?, ?, ?, ?, ?)",
            (kind, title[:200], body[:1000], url[:500], created),
        )
        await self.db.commit()
        return {
            "id": cur.lastrowid,
            "kind": kind,
            "title": title[:200],
            "body": body[:1000],
            "url": url[:500],
            "created_at": created,
            "read": False,
        }

    async def list_notifications(self, limit: int = 50) -> list[dict[str, Any]]:
        async with self.db.execute("select * from notifications order by id desc limit ?", (limit,)) as cur:
            rows = [dict(r) for r in await cur.fetchall()]
        for r in rows:
            r["read"] = bool(r["read"])
        return rows

    async def unread_notifications(self) -> int:
        async with self.db.execute("select count(*) from notifications where read = 0") as cur:
            return int((await cur.fetchone())[0])

    async def mark_notifications_read(self, ids: list[int] | None = None) -> int:
        if ids is None:
            cur = await self.db.execute("update notifications set read = 1 where read = 0")
        elif not ids:
            return 0
        else:
            marks = ",".join("?" * len(ids))
            cur = await self.db.execute(f"update notifications set read = 1 where id in ({marks})", ids)
        await self.db.commit()
        return cur.rowcount

    # Abonnements Web Push
    async def add_subscription(self, subscription: dict[str, Any]) -> None:
        await self.db.execute(
            "insert into push_subscriptions (endpoint, subscription, created_at) values (?, ?, ?) "
            "on conflict(endpoint) do update set subscription = excluded.subscription",
            (subscription["endpoint"], json.dumps(subscription), _now()),
        )
        await self.db.commit()

    async def remove_subscription(self, endpoint: str) -> bool:
        cur = await self.db.execute("delete from push_subscriptions where endpoint = ?", (endpoint,))
        await self.db.commit()
        return cur.rowcount == 1

    async def subscriptions(self) -> list[dict[str, Any]]:
        async with self.db.execute("select subscription from push_subscriptions") as cur:
            return [json.loads(r[0]) for r in await cur.fetchall()]

    # Réglages saisis dans l'app (clés et URL des intégrations)
    async def set_secret(self, name: str, value: str) -> None:
        await self.db.execute(
            "insert into secrets (name, value, updated_at) values (?, ?, ?) "
            "on conflict(name) do update set value = excluded.value, updated_at = excluded.updated_at",
            (name, value, _now()),
        )
        await self.db.commit()

    async def delete_secret(self, name: str) -> bool:
        cur = await self.db.execute("delete from secrets where name = ?", (name,))
        await self.db.commit()
        return cur.rowcount == 1

    async def secrets(self) -> dict[str, str]:
        async with self.db.execute("select name, value from secrets") as cur:
            return {r[0]: r[1] for r in await cur.fetchall()}

    # Comptes mail et agenda (orchestrator/mail.py)
    async def add_mail_account(self, kind: str, label: str, email: str, config: str) -> str:
        aid = uuid.uuid4().hex[:10]
        await self.db.execute(
            "insert into mail_accounts (id, kind, label, email, config, created_at) values (?, ?, ?, ?, ?, ?)",
            (aid, kind, label[:80], email[:200], config, _now()),
        )
        await self.db.commit()
        return aid

    async def update_mail_account(self, aid: str, config: str) -> None:
        await self.db.execute("update mail_accounts set config = ? where id = ?", (config, aid))
        await self.db.commit()

    async def delete_mail_account(self, aid: str) -> bool:
        cur = await self.db.execute("delete from mail_accounts where id = ?", (aid,))
        await self.db.commit()
        return cur.rowcount == 1

    async def mail_accounts(self) -> list[dict[str, Any]]:
        async with self.db.execute("select * from mail_accounts order by created_at") as cur:
            return [dict(r) for r in await cur.fetchall()]

    # Valeurs JSON (profil de l'extension Autofill, etc.)
    async def get_value(self, key: str) -> Any:
        async with self.db.execute("select value from kv where key = ?", (key,)) as cur:
            row = await cur.fetchone()
        return json.loads(row["value"]) if row else None

    async def set_value(self, key: str, value: Any) -> None:
        await self.db.execute(
            "insert into kv (key, value, updated_at) values (?, ?, ?) "
            "on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at",
            (key, json.dumps(value, ensure_ascii=False), _now()),
        )
        await self.db.commit()

    # Candidatures signalées par l'extension : un statut plus avancé n'est jamais rétrogradé.
    async def upsert_application(self, url: str, company: str, title: str, ats: str, status: str) -> bool:
        """Renvoie True si la candidature est nouvelle ou a avancé."""
        order = ["applying", "applied"]
        async with self.db.execute("select status from applications where url = ?", (url,)) as cur:
            row = await cur.fetchone()
        if row and order.index(row["status"]) >= order.index(status):
            return False
        now = _now()
        await self.db.execute(
            "insert into applications (url, company, title, ats, status, created_at, updated_at) "
            "values (?, ?, ?, ?, ?, ?, ?) on conflict(url) do update set status = excluded.status, "
            "updated_at = excluded.updated_at",
            (url, company, title, ats, status, now, now),
        )
        await self.db.commit()
        return True

    async def applications(self, limit: int = 100) -> list[dict[str, Any]]:
        async with self.db.execute(
            "select * from applications order by updated_at desc limit ?", (limit,)
        ) as cur:
            return [dict(r) for r in await cur.fetchall()]
