"""Accès au stockage du graphe. Deux implémentations du même contrat :

- Neo4jBackend (kg/neo4j_backend.py) : la production ;
- MemoryBackend (ici) : tests et développement sans Docker, même comportement à petite échelle.

Les nœuds circulent sous forme de dicts :
  Entity  {id, key, name, type, aliases, alias_keys, summary, updated_at, created_batch, embedding}
  Episode {id, hash, source, date, text, processed, processed_batch, embedding}
  Summary {id, scope, text, updated_at, embedding}
  Page    {slug, title, text, created_at, updated_at}  (texte complet, sans embedding)
  PageChunk {id, page, title, text, updated_at, embedding}  (morceaux indexés d'une page)
  Relation{id, source, target, type, valid_from, valid_to, confidence, created_batch, updated_at}
"""

import copy
import uuid
from collections import defaultdict
from typing import Any, Protocol

from .embed import cosine

Node = dict[str, Any]


class GraphBackend(Protocol):
    async def ensure_schema(self, dim: int) -> None: ...
    async def close(self) -> None: ...

    async def episode_exists(self, hash_: str) -> bool: ...
    async def add_episode(self, ep: Node) -> str: ...
    async def pending_episodes(self, limit: int) -> list[Node]: ...
    async def oldest_pending_age_hours(self) -> float | None: ...
    async def mark_processed(self, ids: list[str], batch: str) -> int: ...
    async def unmark_processed(self, batch: str) -> int: ...

    async def find_entity(self, key: str) -> Node | None: ...
    async def save_entity(self, entity: Node) -> None: ...
    async def delete_entity(self, key: str) -> None: ...
    async def link_mentions(self, episode_ids: list[str], key: str) -> None: ...

    async def find_relation(self, source: str, target: str, type_: str) -> Node | None: ...
    async def save_relation(self, rel: Node) -> None: ...
    async def delete_relation(self, rel_id: str) -> None: ...
    async def merge_entities(self, keep: str, drop: str) -> int: ...

    async def find_summary(self, scope: str) -> Node | None: ...
    async def save_summary(self, summary: Node) -> None: ...
    async def delete_summary(self, scope: str) -> None: ...

    async def find_page(self, slug: str) -> Node | None: ...
    async def list_pages(self) -> list[Node]: ...
    async def save_page(self, page: Node, chunks: list[Node]) -> None: ...
    async def delete_page(self, slug: str) -> None: ...

    async def vector_search(self, label: str, vec: list[float], k: int) -> list[tuple[Node, float]]: ...
    async def neighborhood(self, keys: list[str], hops: int, limit: int) -> list[Node]: ...
    async def entities_for_episodes(self, episode_ids: list[str]) -> list[Node]: ...
    async def degrees(self, keys: list[str]) -> dict[str, int]: ...
    async def recent_episodes_for(self, key: str, limit: int) -> list[Node]: ...
    async def relations_of(self, key: str) -> list[Node]: ...

    async def log_write(self, entry: Node) -> None: ...
    async def logs_for_batch(self, batch: str) -> list[Node]: ...
    async def stats(self) -> dict[str, int]: ...


class MemoryBackend:
    def __init__(self) -> None:
        self.entities: dict[str, Node] = {}
        self.episodes: dict[str, Node] = {}
        self.summaries: dict[str, Node] = {}
        self.pages: dict[str, Node] = {}
        self.page_chunks: dict[str, Node] = {}
        self.relations: dict[str, Node] = {}
        self.mentions: set[tuple[str, str]] = set()  # (episode_id, entity_key)
        self.logs: list[Node] = []

    async def ensure_schema(self, dim: int) -> None:
        return None

    async def close(self) -> None:
        return None

    # Épisodes
    async def episode_exists(self, hash_: str) -> bool:
        return any(e["hash"] == hash_ for e in self.episodes.values())

    async def add_episode(self, ep: Node) -> str:
        ep = dict(ep)
        ep.setdefault("id", str(uuid.uuid4()))
        self.episodes[ep["id"]] = ep
        return ep["id"]

    async def pending_episodes(self, limit: int) -> list[Node]:
        pending = [e for e in self.episodes.values() if not e["processed"]]
        return [copy.deepcopy(e) for e in sorted(pending, key=lambda e: e["date"])[:limit]]

    async def oldest_pending_age_hours(self) -> float | None:
        from datetime import UTC, datetime

        pending = [e for e in self.episodes.values() if not e["processed"]]
        if not pending:
            return None
        oldest = min(e.get("ingested_at") or e["date"] for e in pending)
        return (datetime.now(UTC) - datetime.fromisoformat(oldest)).total_seconds() / 3600

    async def mark_processed(self, ids: list[str], batch: str) -> int:
        n = 0
        for i in ids:
            ep = self.episodes.get(i)
            if ep and not ep["processed"]:
                ep["processed"], ep["processed_batch"] = True, batch
                n += 1
        return n

    async def unmark_processed(self, batch: str) -> int:
        n = 0
        for ep in self.episodes.values():
            if ep.get("processed_batch") == batch:
                ep["processed"], ep["processed_batch"] = False, None
                n += 1
        return n

    # Entités
    async def find_entity(self, key: str) -> Node | None:
        if key in self.entities:
            return copy.deepcopy(self.entities[key])
        for e in self.entities.values():
            if key in e.get("alias_keys", []):
                return copy.deepcopy(e)
        return None

    async def save_entity(self, entity: Node) -> None:
        self.entities[entity["key"]] = copy.deepcopy(entity)

    async def delete_entity(self, key: str) -> None:
        self.entities.pop(key, None)
        self.mentions = {m for m in self.mentions if m[1] != key}
        for rid in [r for r, rel in self.relations.items() if key in (rel["source"], rel["target"])]:
            del self.relations[rid]

    async def link_mentions(self, episode_ids: list[str], key: str) -> None:
        for i in episode_ids:
            if i in self.episodes:
                self.mentions.add((i, key))

    # Relations
    async def find_relation(self, source: str, target: str, type_: str) -> Node | None:
        for r in self.relations.values():
            if (r["source"], r["target"], r["type"]) == (source, target, type_) and r.get("valid_to") is None:
                return copy.deepcopy(r)
        return None

    async def save_relation(self, rel: Node) -> None:
        self.relations[rel["id"]] = copy.deepcopy(rel)

    async def delete_relation(self, rel_id: str) -> None:
        self.relations.pop(rel_id, None)

    async def merge_entities(self, keep: str, drop: str) -> int:
        moved = 0
        for r in self.relations.values():
            if r["source"] == drop:
                r["source"] = keep
                moved += 1
            if r["target"] == drop:
                r["target"] = keep
                moved += 1
        # Une relation devenue boucle (A -> A) après la fusion n'a plus de sens.
        for rid in [rid for rid, r in self.relations.items() if r["source"] == r["target"]]:
            del self.relations[rid]
        self.mentions = {(ep, keep if k == drop else k) for ep, k in self.mentions}
        self.entities.pop(drop, None)
        return moved

    # Synthèses
    async def find_summary(self, scope: str) -> Node | None:
        s = self.summaries.get(scope)
        return copy.deepcopy(s) if s else None

    async def save_summary(self, summary: Node) -> None:
        self.summaries[summary["scope"]] = copy.deepcopy(summary)

    async def delete_summary(self, scope: str) -> None:
        self.summaries.pop(scope, None)

    # Pages
    async def find_page(self, slug: str) -> Node | None:
        p = self.pages.get(slug)
        return copy.deepcopy(p) if p else None

    async def list_pages(self) -> list[Node]:
        return sorted((copy.deepcopy(p) for p in self.pages.values()), key=lambda p: p["slug"])

    async def save_page(self, page: Node, chunks: list[Node]) -> None:
        await self.delete_page(page["slug"])
        self.pages[page["slug"]] = copy.deepcopy(page)
        for c in chunks:
            self.page_chunks[c["id"]] = copy.deepcopy(c)

    async def delete_page(self, slug: str) -> None:
        self.pages.pop(slug, None)
        for cid in [cid for cid, c in self.page_chunks.items() if c["page"] == slug]:
            del self.page_chunks[cid]

    # Lecture
    def _pool(self, label: str) -> list[Node]:
        return list(
            {
                "Entity": self.entities,
                "Episode": self.episodes,
                "Summary": self.summaries,
                "PageChunk": self.page_chunks,
            }[label].values()
        )

    async def vector_search(self, label: str, vec: list[float], k: int) -> list[tuple[Node, float]]:
        scored = [(n, cosine(vec, n["embedding"])) for n in self._pool(label) if n.get("embedding")]
        scored.sort(key=lambda x: x[1], reverse=True)
        return [(copy.deepcopy(n), s) for n, s in scored[:k]]

    async def neighborhood(self, keys: list[str], hops: int, limit: int) -> list[Node]:
        frontier, seen_nodes = set(keys), set(keys)
        found: dict[str, Node] = {}
        for hop in range(1, hops + 1):
            nxt: set[str] = set()
            for r in self.relations.values():
                if r["source"] in frontier or r["target"] in frontier:
                    if r["id"] not in found:
                        src, dst = self.entities.get(r["source"]), self.entities.get(r["target"])
                        if not src or not dst:
                            continue
                        found[r["id"]] = {
                            **r,
                            "source_name": src["name"],
                            "target_name": dst["name"],
                            "hop": hop,
                        }
                    for end in (r["source"], r["target"]):
                        if end not in seen_nodes:
                            nxt.add(end)
            seen_nodes |= nxt
            frontier = nxt
        return list(found.values())[:limit]

    async def entities_for_episodes(self, episode_ids: list[str]) -> list[Node]:
        keys = {k for ep, k in self.mentions if ep in episode_ids}
        return [copy.deepcopy(self.entities[k]) for k in keys if k in self.entities]

    async def degrees(self, keys: list[str]) -> dict[str, int]:
        deg: dict[str, int] = defaultdict(int)
        for r in self.relations.values():
            for end in (r["source"], r["target"]):
                if end in keys:
                    deg[end] += 1
        return {k: deg.get(k, 0) for k in keys}

    async def recent_episodes_for(self, key: str, limit: int) -> list[Node]:
        eps = [self.episodes[ep] for ep, k in self.mentions if k == key and ep in self.episodes]
        return [copy.deepcopy(e) for e in sorted(eps, key=lambda e: e["date"], reverse=True)[:limit]]

    async def relations_of(self, key: str) -> list[Node]:
        out = []
        for r in self.relations.values():
            if key in (r["source"], r["target"]):
                src, dst = self.entities.get(r["source"]), self.entities.get(r["target"])
                if src and dst:
                    out.append({**r, "source_name": src["name"], "target_name": dst["name"]})
        return out

    # Journal
    async def log_write(self, entry: Node) -> None:
        self.logs.append(copy.deepcopy(entry))

    async def logs_for_batch(self, batch: str) -> list[Node]:
        return [copy.deepcopy(e) for e in self.logs if e["batch"] == batch]

    async def stats(self) -> dict[str, int]:
        return {
            "entities": len(self.entities),
            "relations": len(self.relations),
            "episodes": len(self.episodes),
            "pending_episodes": sum(1 for e in self.episodes.values() if not e["processed"]),
            "summaries": len(self.summaries),
            "pages": len(self.pages),
        }
