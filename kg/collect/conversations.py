"""Exports de conversations : export à messages « chat_messages » (conversations.json) et ChatGPT (conversations.json)."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from . import RawDocument


def _parse_date(value: Any) -> datetime:
    if isinstance(value, int | float):
        return datetime.fromtimestamp(value, tz=UTC)
    if isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
        except ValueError:
            pass
    return datetime.now(UTC)


def _chat_messages(conv: dict[str, Any]) -> RawDocument | None:
    lines = []
    for m in conv.get("chat_messages", []):
        who = "Moi" if m.get("sender") == "human" else "Assistant"
        text = m.get("text") or " ".join(
            c.get("text", "") for c in m.get("content", []) if isinstance(c, dict) and c.get("type") == "text"
        )
        if text.strip():
            lines.append(f"{who} : {text.strip()}")
    if not lines:
        return None
    title = conv.get("name") or "Sans titre"
    return RawDocument(
        source=f"conversation:export:{conv.get('uuid', title)}",
        date=_parse_date(conv.get("updated_at") or conv.get("created_at")),
        text=f"# {title}\n\n" + "\n\n".join(lines),
    )


def _chatgpt(conv: dict[str, Any]) -> RawDocument | None:
    nodes = conv.get("mapping", {}).values()
    msgs = []
    for node in nodes:
        m = node.get("message") or {}
        role = (m.get("author") or {}).get("role")
        parts = (m.get("content") or {}).get("parts") or []
        text = " ".join(p for p in parts if isinstance(p, str)).strip()
        if role in ("user", "assistant") and text:
            msgs.append((m.get("create_time") or 0, "Moi" if role == "user" else "ChatGPT", text))
    if not msgs:
        return None
    msgs.sort(key=lambda x: x[0])
    title = conv.get("title") or "Sans titre"
    return RawDocument(
        source=f"conversation:chatgpt:{conv.get('id', title)}",
        date=_parse_date(conv.get("update_time") or conv.get("create_time")),
        text=f"# {title}\n\n" + "\n\n".join(f"{who} : {t}" for _, who, t in msgs),
    )


def collect_conversations(path: Path, since: datetime | None = None) -> Iterator[RawDocument]:
    data = json.loads(Path(path).expanduser().read_text(encoding="utf-8"))
    for conv in data if isinstance(data, list) else []:
        doc = (
            _chat_messages(conv) if "chat_messages" in conv else _chatgpt(conv) if "mapping" in conv else None
        )
        if doc and (since is None or doc.date >= since):
            yield doc
