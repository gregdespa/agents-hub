"""Implémentation Neo4j du contrat GraphBackend (voir kg/backend.py)."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from neo4j import AsyncDriver, AsyncGraphDatabase

from .backend import Node

SCHEMA_FILE = Path(__file__).with_name("schema.cypher")
VECTOR_INDEX = {
    "Entity": "entity_embedding",
    "Episode": "episode_embedding",
    "Summary": "summary_embedding",
    "PageChunk": "pagechunk_embedding",
}


def schema_statements(dim: int) -> list[str]:
    text = "\n".join(
        line for line in SCHEMA_FILE.read_text().splitlines() if not line.strip().startswith("//")
    )
    # Les paramètres ne sont pas admis dans OPTIONS : la dimension est un entier validé, insérée telle quelle.
    return [s.strip().replace("$dim", str(int(dim))) for s in text.split(";") if s.strip()]


class Neo4jBackend:
    def __init__(
        self, uri: str, user: str, password: str, database: str = "neo4j", driver: AsyncDriver | None = None
    ):
        self.driver = driver or AsyncGraphDatabase.driver(uri, auth=(user, password))
        self.database = database

    async def _run(self, query: str, **params: Any) -> list[dict[str, Any]]:
        records, _, _ = await self.driver.execute_query(query, params, database_=self.database)
        return [r.data() for r in records]

    async def ensure_schema(self, dim: int) -> None:
        for stmt in schema_statements(dim):
            await self._run(stmt)

    async def close(self) -> None:
        await self.driver.close()

    # Épisodes
    async def episode_exists(self, hash_: str) -> bool:
        rows = await self._run("MATCH (e:Episode {hash: $h}) RETURN count(e) AS n", h=hash_)
        return rows[0]["n"] > 0

    async def add_episode(self, ep: Node) -> str:
        await self._run("CREATE (e:Episode) SET e = $props", props=ep)
        return ep["id"]

    async def pending_episodes(self, limit: int) -> list[Node]:
        rows = await self._run(
            "MATCH (e:Episode {processed: false}) RETURN e{.*} AS e ORDER BY e.date LIMIT $limit", limit=limit
        )
        return [r["e"] for r in rows]

    async def oldest_pending_age_hours(self) -> float | None:
        rows = await self._run(
            "MATCH (e:Episode {processed: false}) RETURN min(coalesce(e.ingested_at, e.date)) AS oldest"
        )
        oldest = rows[0]["oldest"]
        if not oldest:
            return None
        return (datetime.now(UTC) - datetime.fromisoformat(oldest)).total_seconds() / 3600

    async def mark_processed(self, ids: list[str], batch: str) -> int:
        rows = await self._run(
            "MATCH (e:Episode) WHERE e.id IN $ids AND e.processed = false "
            "SET e.processed = true, e.processed_batch = $batch RETURN count(e) AS n",
            ids=ids,
            batch=batch,
        )
        return rows[0]["n"]

    async def unmark_processed(self, batch: str) -> int:
        rows = await self._run(
            "MATCH (e:Episode {processed_batch: $batch}) SET e.processed = false, e.processed_batch = null "
            "RETURN count(e) AS n",
            batch=batch,
        )
        return rows[0]["n"]

    # Entités
    async def find_entity(self, key: str) -> Node | None:
        rows = await self._run(
            "MATCH (e:Entity) WHERE e.key = $key OR $key IN e.alias_keys RETURN e{.*} AS e "
            "ORDER BY CASE WHEN e.key = $key THEN 0 ELSE 1 END LIMIT 1",
            key=key,
        )
        return rows[0]["e"] if rows else None

    async def save_entity(self, entity: Node) -> None:
        await self._run("MERGE (e:Entity {key: $key}) SET e = $props", key=entity["key"], props=entity)

    async def delete_entity(self, key: str) -> None:
        await self._run("MATCH (e:Entity {key: $key}) DETACH DELETE e", key=key)

    async def link_mentions(self, episode_ids: list[str], key: str) -> None:
        await self._run(
            "MATCH (e:Entity {key: $key}) MATCH (ep:Episode) WHERE ep.id IN $ids MERGE (ep)-[:MENTIONS]->(e)",
            key=key,
            ids=episode_ids,
        )

    # Relations
    async def find_relation(self, source: str, target: str, type_: str) -> Node | None:
        rows = await self._run(
            "MATCH (a:Entity {key: $s})-[r:REL {type: $t}]->(b:Entity {key: $d}) WHERE r.valid_to IS NULL "
            "RETURN r{.*, source: a.key, target: b.key} AS r LIMIT 1",
            s=source,
            d=target,
            t=type_,
        )
        return rows[0]["r"] if rows else None

    async def save_relation(self, rel: Node) -> None:
        props = {
            k: v for k, v in rel.items() if k not in ("source", "target", "source_name", "target_name", "hop")
        }
        await self._run(
            "MATCH (a:Entity {key: $s}), (b:Entity {key: $d}) "
            "OPTIONAL MATCH ()-[old:REL {id: $id}]->() DELETE old "
            "WITH a, b CREATE (a)-[r:REL]->(b) SET r = $props",
            s=rel["source"],
            d=rel["target"],
            id=rel["id"],
            props=props,
        )

    async def delete_relation(self, rel_id: str) -> None:
        await self._run("MATCH ()-[r:REL {id: $id}]->() DELETE r", id=rel_id)

    async def merge_entities(self, keep: str, drop: str) -> int:
        # Sans APOC : on recopie chaque relation de `drop` sur `keep`, puis on supprime `drop`
        # (DETACH DELETE retire aussi les relations entre les deux, qui deviendraient des boucles).
        out = await self._run(
            "MATCH (k:Entity {key: $keep}), (d:Entity {key: $drop}) "
            "MATCH (d)-[r:REL]->(t:Entity) WHERE t <> k "
            "CREATE (k)-[n:REL]->(t) SET n = properties(r) RETURN count(n) AS n",
            keep=keep,
            drop=drop,
        )
        inc = await self._run(
            "MATCH (k:Entity {key: $keep}), (d:Entity {key: $drop}) "
            "MATCH (s:Entity)-[r:REL]->(d) WHERE s <> k "
            "CREATE (s)-[n:REL]->(k) SET n = properties(r) RETURN count(n) AS n",
            keep=keep,
            drop=drop,
        )
        await self._run(
            "MATCH (k:Entity {key: $keep}), (d:Entity {key: $drop}) "
            "OPTIONAL MATCH (ep:Episode)-[:MENTIONS]->(d) "
            "WITH k, d, collect(ep) AS eps "
            "FOREACH (e IN eps | MERGE (e)-[:MENTIONS]->(k)) "
            "DETACH DELETE d",
            keep=keep,
            drop=drop,
        )
        return out[0]["n"] + inc[0]["n"]

    # Synthèses
    async def find_summary(self, scope: str) -> Node | None:
        rows = await self._run("MATCH (s:Summary {scope: $scope}) RETURN s{.*} AS s", scope=scope)
        return rows[0]["s"] if rows else None

    async def save_summary(self, summary: Node) -> None:
        await self._run(
            "MERGE (s:Summary {scope: $scope}) SET s = $props", scope=summary["scope"], props=summary
        )

    async def delete_summary(self, scope: str) -> None:
        await self._run("MATCH (s:Summary {scope: $scope}) DELETE s", scope=scope)

    # Pages
    async def find_page(self, slug: str) -> Node | None:
        rows = await self._run("MATCH (p:Page {slug: $slug}) RETURN p{.*} AS p", slug=slug)
        return rows[0]["p"] if rows else None

    async def list_pages(self) -> list[Node]:
        rows = await self._run("MATCH (p:Page) RETURN p{.*} AS p ORDER BY p.slug")
        return [r["p"] for r in rows]

    async def save_page(self, page: Node, chunks: list[Node]) -> None:
        # Une seule transaction : la page et ses morceaux changent ensemble.
        async def work(tx) -> None:
            await tx.run("MATCH (c:PageChunk {page: $slug}) DELETE c", slug=page["slug"])
            await tx.run("MERGE (p:Page {slug: $slug}) SET p = $props", slug=page["slug"], props=page)
            await tx.run("UNWIND $chunks AS c CREATE (n:PageChunk) SET n = c", chunks=chunks)

        async with self.driver.session(database=self.database) as session:
            await session.execute_write(work)

    async def delete_page(self, slug: str) -> None:
        await self._run("MATCH (c:PageChunk {page: $slug}) DELETE c", slug=slug)
        await self._run("MATCH (p:Page {slug: $slug}) DELETE p", slug=slug)

    # Lecture
    async def vector_search(self, label: str, vec: list[float], k: int) -> list[tuple[Node, float]]:
        rows = await self._run(
            "CALL db.index.vector.queryNodes($index, $k, $vec) YIELD node, score "
            "RETURN node{.*, embedding: null} AS n, score",
            index=VECTOR_INDEX[label],
            k=k,
            vec=vec,
        )
        # Neo4j renvoie (1 + cos) / 2 : on revient au cosinus pour garder les mêmes seuils qu'en mémoire.
        return [(r["n"], 2 * r["score"] - 1) for r in rows]

    async def neighborhood(self, keys: list[str], hops: int, limit: int) -> list[Node]:
        hops = max(1, min(2, int(hops)))
        rows = await self._run(
            f"MATCH (s:Entity) WHERE s.key IN $keys "
            f"MATCH p = (s)-[:REL*1..{hops}]-(:Entity) "
            "UNWIND range(0, length(p) - 1) AS i "
            "WITH relationships(p)[i] AS r, i + 1 AS hop "
            "WITH r, min(hop) AS hop "
            "MATCH (a:Entity)-[r]->(b:Entity) "
            "RETURN r{.*, source: a.key, target: b.key, source_name: a.name, target_name: b.name, hop: hop} AS r "
            "ORDER BY hop LIMIT $limit",
            keys=keys,
            limit=limit,
        )
        return [r["r"] for r in rows]

    async def entities_for_episodes(self, episode_ids: list[str]) -> list[Node]:
        rows = await self._run(
            "MATCH (ep:Episode)-[:MENTIONS]->(e:Entity) WHERE ep.id IN $ids "
            "RETURN DISTINCT e{.*, embedding: null} AS e",
            ids=episode_ids,
        )
        return [r["e"] for r in rows]

    async def degrees(self, keys: list[str]) -> dict[str, int]:
        rows = await self._run(
            "MATCH (e:Entity) WHERE e.key IN $keys RETURN e.key AS key, COUNT { (e)-[:REL]-() } AS d",
            keys=keys,
        )
        return {r["key"]: r["d"] for r in rows}

    async def recent_episodes_for(self, key: str, limit: int) -> list[Node]:
        rows = await self._run(
            "MATCH (ep:Episode)-[:MENTIONS]->(:Entity {key: $key}) "
            "RETURN ep{.*, embedding: null} AS ep ORDER BY ep.date DESC LIMIT $limit",
            key=key,
            limit=limit,
        )
        return [r["ep"] for r in rows]

    async def relations_of(self, key: str) -> list[Node]:
        rows = await self._run(
            "MATCH (a:Entity)-[r:REL]->(b:Entity) WHERE a.key = $key OR b.key = $key "
            "RETURN r{.*, source: a.key, target: b.key, source_name: a.name, target_name: b.name} AS r "
            "ORDER BY r.updated_at DESC LIMIT 100",
            key=key,
        )
        return [r["r"] for r in rows]

    # Journal
    async def log_write(self, entry: Node) -> None:
        await self._run("CREATE (w:WriteLog) SET w = $props", props=entry)

    async def logs_for_batch(self, batch: str) -> list[Node]:
        rows = await self._run("MATCH (w:WriteLog {batch: $b}) RETURN w{.*} AS w ORDER BY w.ts", b=batch)
        return [r["w"] for r in rows]

    async def stats(self) -> dict[str, int]:
        rows = await self._run(
            "RETURN COUNT { (:Entity) } AS entities, COUNT { ()-[:REL]->() } AS relations, "
            "COUNT { (:Episode) } AS episodes, COUNT { (:Episode {processed: false}) } AS pending_episodes, "
            "COUNT { (:Summary) } AS summaries, COUNT { (:Page) } AS pages"
        )
        return rows[0]
