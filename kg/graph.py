"""Opérations du graphe : écriture journalisée (annulable par lot) et lecture d'une entité.

Les écritures calculent elles-mêmes les embeddings : un appelant (routine, collecteur) n'envoie que du texte.
Chaque écriture est rattachée à un lot (`batch`) et journalisée avec l'état précédent, ce qui permet
d'annuler une ingestion ratée (kg/undo.py).
"""

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from .backend import GraphBackend, Node
from .chunk import chunk_text, text_hash
from .embed import Embedder
from .types import EntityIn, EpisodeIn, RelationIn, entity_key

EMBEDDING_FIELDS = ("embedding",)


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


def new_batch(actor: str) -> str:
    return f"{actor}-{datetime.now(UTC):%Y%m%dT%H%M%S}-{uuid.uuid4().hex[:6]}"


def _public(node: Node | None) -> Node | None:
    if node is None:
        return None
    return {k: v for k, v in node.items() if k not in EMBEDDING_FIELDS and k != "alias_keys"}


def _entity_text(e: Node) -> str:
    aliases = ", ".join(e.get("aliases") or [])
    parts = [f"{e['name']} ({e['type']})"]
    if aliases:
        parts.append(f"alias : {aliases}")
    if e.get("summary"):
        parts.append(e["summary"])
    return ". ".join(parts)


class KnowledgeGraph:
    def __init__(self, backend: GraphBackend, embedder: Embedder):
        self.backend = backend
        self.embedder = embedder

    async def _log(self, batch: str, actor: str, op: str, payload: dict[str, Any]) -> None:
        await self.backend.log_write(
            {
                "batch": batch,
                "actor": actor,
                "op": op,
                "payload": json.dumps(payload, default=str),
                "ts": now_iso(),
            }
        )

    # Épisodes (collecteurs, orchestrateur)
    async def add_episode(self, ep: EpisodeIn, *, chunk: bool = True) -> list[str]:
        """Découpe, déduplique et enregistre un texte brut comme épisodes non traités."""
        pieces = chunk_text(ep.text) if chunk else [ep.text]
        new: list[tuple[str, str]] = []
        for piece in pieces:
            h = text_hash(f"{ep.source}\n{piece}")
            if not await self.backend.episode_exists(h):
                new.append((h, piece))
        if not new:
            return []
        vectors = await self.embedder.embed([p for _, p in new])
        ids = []
        for (h, piece), vec in zip(new, vectors, strict=True):
            ids.append(
                await self.backend.add_episode(
                    {
                        "id": str(uuid.uuid4()),
                        "hash": h,
                        "source": ep.source,
                        "date": ep.date.astimezone(UTC).isoformat(),
                        "ingested_at": now_iso(),
                        "text": piece,
                        "processed": False,
                        "processed_batch": None,
                        "embedding": vec,
                    }
                )
            )
        return ids

    async def pending_episodes(self, limit: int) -> list[Node]:
        return [_public(e) for e in await self.backend.pending_episodes(limit)]  # type: ignore[misc]

    async def mark_processed(self, ids: list[str], batch: str, actor: str) -> int:
        n = await self.backend.mark_processed(ids, batch)
        await self._log(batch, actor, "mark_processed", {"ids": ids})
        return n

    # Entités
    async def upsert_entities(self, items: list[EntityIn], batch: str, actor: str) -> list[dict[str, Any]]:
        prepared: list[tuple[EntityIn, Node | None, Node]] = []
        for item in items:
            key = entity_key(item.name)
            existing = await self.backend.find_entity(key)
            for alias in item.aliases:
                if existing:
                    break
                existing = await self.backend.find_entity(entity_key(alias))
            if existing:
                merged_aliases = list(dict.fromkeys([*existing.get("aliases", []), *item.aliases]))
                if item.name != existing["name"] and item.name not in merged_aliases:
                    merged_aliases.append(item.name)
                entity = {
                    **existing,
                    "aliases": merged_aliases,
                    "alias_keys": sorted({entity_key(a) for a in merged_aliases} - {existing["key"]}),
                    "summary": item.summary or existing.get("summary", ""),
                    "updated_at": now_iso(),
                }
            else:
                entity = {
                    "id": str(uuid.uuid4()),
                    "key": key,
                    "name": item.name,
                    "type": item.type,
                    "aliases": item.aliases,
                    "alias_keys": sorted({entity_key(a) for a in item.aliases} - {key}),
                    "summary": item.summary,
                    "updated_at": now_iso(),
                    "created_batch": batch,
                }
            prepared.append((item, existing, entity))

        vectors = await self.embedder.embed([_entity_text(e) for _, _, e in prepared])
        results = []
        for (item, existing, entity), vec in zip(prepared, vectors, strict=True):
            entity["embedding"] = vec
            await self.backend.save_entity(entity)
            if item.episode_ids:
                await self.backend.link_mentions(item.episode_ids, entity["key"])
            prev = _public(existing)
            await self._log(
                batch,
                actor,
                "upsert_entity",
                {"key": entity["key"], "created": existing is None, "prev": prev},
            )
            results.append({"key": entity["key"], "name": entity["name"], "created": existing is None})
        return results

    async def upsert_relations(self, items: list[RelationIn], batch: str, actor: str) -> list[dict[str, Any]]:
        results = []
        for item in items:
            src = await self.backend.find_entity(entity_key(item.source))
            dst = await self.backend.find_entity(entity_key(item.target))
            if not src or not dst:
                missing = item.source if not src else item.target
                results.append(
                    {"ok": False, "error": f"entité inconnue : {missing} (créer l'entité d'abord)"}
                )
                continue
            existing = await self.backend.find_relation(src["key"], dst["key"], item.type)
            rel = {
                **(existing or {"id": str(uuid.uuid4()), "created_batch": batch}),
                "source": src["key"],
                "target": dst["key"],
                "type": item.type,
                "valid_from": (
                    item.valid_from.isoformat() if item.valid_from else (existing or {}).get("valid_from")
                ),
                "valid_to": item.valid_to.isoformat() if item.valid_to else None,
                "confidence": item.confidence,
                "updated_at": now_iso(),
            }
            await self.backend.save_relation(rel)
            if item.episode_id:
                await self.backend.link_mentions([item.episode_id], src["key"])
                await self.backend.link_mentions([item.episode_id], dst["key"])
            await self._log(
                batch,
                actor,
                "upsert_relation",
                {"id": rel["id"], "created": existing is None, "prev": existing},
            )
            results.append({"ok": True, "id": rel["id"], "created": existing is None})
        return results

    async def merge_entities(self, keep: str, drop: str, batch: str, actor: str) -> dict[str, Any]:
        a = await self.backend.find_entity(entity_key(keep))
        b = await self.backend.find_entity(entity_key(drop))
        if not a or not b:
            return {"ok": False, "error": "entité introuvable"}
        if a["key"] == b["key"]:
            return {"ok": False, "error": "même entité"}
        aliases = list(dict.fromkeys([*a.get("aliases", []), b["name"], *b.get("aliases", [])]))
        summary = a.get("summary") or b.get("summary", "")
        merged = {
            **a,
            "aliases": aliases,
            "alias_keys": sorted({entity_key(x) for x in aliases} - {a["key"]}),
            "summary": summary,
            "updated_at": now_iso(),
        }
        merged["embedding"] = (await self.embedder.embed([_entity_text(merged)]))[0]
        moved = await self.backend.merge_entities(a["key"], b["key"])
        await self.backend.save_entity(merged)
        # La fusion n'est pas annulable automatiquement : le journal garde les deux états pour une reprise à la main.
        await self._log(
            batch, actor, "merge_entities", {"keep": _public(a), "drop": _public(b), "moved": moved}
        )
        return {"ok": True, "key": a["key"], "moved_relations": moved}

    async def write_summary(self, scope: str, text: str, batch: str, actor: str) -> dict[str, Any]:
        existing = await self.backend.find_summary(scope)
        vec = (await self.embedder.embed([f"{scope}\n{text}"]))[0]
        await self.backend.save_summary(
            {
                "id": (existing or {}).get("id") or str(uuid.uuid4()),
                "scope": scope,
                "text": text,
                "updated_at": now_iso(),
                "embedding": vec,
            }
        )
        await self._log(batch, actor, "write_summary", {"scope": scope, "prev": _public(existing)})
        return {"ok": True, "scope": scope, "created": existing is None}

    async def get_summary(self, scope: str) -> Node | None:
        return _public(await self.backend.find_summary(scope))

    # Pages : markdown libre écrit par Grégoire ou ses sessions Claude (hackathons, CV, projets…).
    # Le texte complet est gardé tel quel ; ses morceaux sont indexés pour search_context. Aucun LLM.
    async def _save_page(self, slug: str, title: str, text: str, created_at: str | None) -> Node:
        now = now_iso()
        page = {
            "slug": slug,
            "title": title,
            "text": text,
            "created_at": created_at or now,
            "updated_at": now,
        }
        pieces = chunk_text(text) or [text]
        vectors = await self.embedder.embed([f"{title}\n{piece}" for piece in pieces])
        chunks = [
            {
                "id": str(uuid.uuid4()),
                "page": slug,
                "title": title,
                "text": piece,
                "updated_at": now,
                "embedding": v,
            }
            for piece, v in zip(pieces, vectors, strict=True)
        ]
        await self.backend.save_page(page, chunks)
        return page

    async def list_pages(self) -> list[Node]:
        return [
            {"slug": p["slug"], "title": p["title"], "updated_at": p["updated_at"], "chars": len(p["text"])}
            for p in await self.backend.list_pages()
        ]

    async def get_page(self, slug: str) -> Node | None:
        return await self.backend.find_page(slug)

    async def write_page(self, slug: str, title: str, text: str, batch: str, actor: str) -> dict[str, Any]:
        prev = await self.backend.find_page(slug)
        page = await self._save_page(slug, title, text, (prev or {}).get("created_at"))
        await self._log(batch, actor, "write_page", {"slug": slug, "prev": prev})
        return {"ok": True, "slug": slug, "created": prev is None, "chars": len(page["text"])}

    async def append_to_page(
        self, slug: str, entry: str, day: str, batch: str, actor: str, title: str | None = None
    ) -> dict[str, Any]:
        prev = await self.backend.find_page(slug)
        line = f"- {day} : {entry.strip()}"
        if prev:
            text = f"{prev['text'].rstrip()}\n{line}\n"
            title = prev["title"]
        else:
            title = title or slug.replace("-", " ").capitalize()
            text = f"# {title}\n\n{line}\n"
        page = await self._save_page(slug, title, text, (prev or {}).get("created_at"))
        await self._log(batch, actor, "write_page", {"slug": slug, "prev": prev})
        return {"ok": True, "slug": slug, "created": prev is None, "chars": len(page["text"])}

    # Lecture d'une entité (outil get_entity, vue web)
    async def get_entity(self, name: str) -> dict[str, Any] | None:
        e = await self.backend.find_entity(entity_key(name))
        if not e:
            return None
        rels = await self.backend.relations_of(e["key"])
        eps = await self.backend.recent_episodes_for(e["key"], 5)
        return {
            **_public(e),  # type: ignore[dict-item]
            "relations": [
                {
                    "source": r["source_name"],
                    "type": r["type"],
                    "target": r["target_name"],
                    "valid_from": r.get("valid_from"),
                    "valid_to": r.get("valid_to"),
                    "confidence": r.get("confidence"),
                }
                for r in rels
            ],
            "recent_episodes": [
                {"source": x["source"], "date": x["date"], "text": x["text"][:300]} for x in eps
            ],
        }

    # Annulation d'un lot (kg/undo.py)
    async def undo_batch(self, batch: str) -> dict[str, int]:
        counts = {"entities": 0, "relations": 0, "summaries": 0, "pages": 0, "episodes": 0, "skipped": 0}
        for entry in reversed(await self.backend.logs_for_batch(batch)):
            payload = json.loads(entry["payload"])
            op = entry["op"]
            if op == "upsert_relation":
                if payload["created"]:
                    await self.backend.delete_relation(payload["id"])
                elif payload.get("prev"):
                    await self.backend.save_relation(payload["prev"])
                counts["relations"] += 1
            elif op == "upsert_entity":
                if payload["created"]:
                    await self.backend.delete_entity(payload["key"])
                elif payload.get("prev"):
                    prev = payload["prev"]
                    prev["alias_keys"] = sorted(
                        {entity_key(a) for a in prev.get("aliases", [])} - {prev["key"]}
                    )
                    prev["embedding"] = (await self.embedder.embed([_entity_text(prev)]))[0]
                    await self.backend.save_entity(prev)
                counts["entities"] += 1
            elif op == "write_summary":
                if payload.get("prev"):
                    prev = payload["prev"]
                    prev["embedding"] = (await self.embedder.embed([f"{prev['scope']}\n{prev['text']}"]))[0]
                    await self.backend.save_summary(prev)
                else:
                    await self.backend.delete_summary(payload["scope"])
                counts["summaries"] += 1
            elif op == "write_page":
                prev = payload.get("prev")
                if prev:
                    await self._save_page(prev["slug"], prev["title"], prev["text"], prev.get("created_at"))
                else:
                    await self.backend.delete_page(payload["slug"])
                counts["pages"] += 1
            elif op == "mark_processed":
                counts["episodes"] += await self.backend.unmark_processed(batch)
            else:
                counts["skipped"] += 1
        return counts
