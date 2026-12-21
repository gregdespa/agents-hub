"""Mesure de latence de search_context (critère de passage de la phase 1 : < 1 s).

uv run python -m kg.bench                 # sur le graphe configuré (Neo4j + Ollama)
KG_BACKEND=memory KG_FAKE_EMBEDDINGS=1 uv run python -m kg.bench --synthetic 2000
"""

import argparse
import asyncio
import random
import statistics
from datetime import UTC, datetime, timedelta

from .config import get_settings
from .factory import build_graph
from .graph import new_batch
from .retrieve import search_context
from .types import EntityIn, EpisodeIn, RelationIn

QUESTIONS = [
    "Où en est le projet hapaxio ?",
    "Qui sont mes prospects ShakeUp en cours ?",
    "Quelles échéances pour le double diplôme Georgia Tech ?",
    "Quels outils j'utilise pour les agents ?",
    "Résume mes notes de la semaine sur la prospection",
]


async def synthetic(kg, n: int) -> None:
    rnd = random.Random(42)
    words = ["projet", "client", "agent", "graphe", "stage", "sport", "lecture", "mistral", "neo4j"]
    batch = new_batch("bench")
    ents = [
        EntityIn(
            name=f"Entité {i} {rnd.choice(words)}",
            type=rnd.choice(["project", "person", "tool", "concept"]),
            summary=" ".join(rnd.choices(words, k=12)),
        )
        for i in range(n)
    ]
    for i in range(0, n, 50):
        await kg.upsert_entities(ents[i : i + 50], batch, "bench")
    rels = [
        RelationIn(source=ents[rnd.randrange(n)].name, target=ents[rnd.randrange(n)].name, type="related_to")
        for _ in range(n * 2)
    ]
    for i in range(0, len(rels), 50):
        await kg.upsert_relations(rels[i : i + 50], batch, "bench")
    for i in range(n // 2):
        await kg.add_episode(
            EpisodeIn(
                source="bench",
                date=datetime.now(UTC) - timedelta(days=i % 200),
                text=" ".join(rnd.choices(words, k=80)) + f" {i}",
            ),
            chunk=False,
        )


async def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--synthetic", type=int, default=0)
    p.add_argument("--runs", type=int, default=5)
    args = p.parse_args()
    s = get_settings()
    kg = build_graph(s)
    try:
        if args.synthetic:
            await synthetic(kg, args.synthetic)
        times = []
        for _ in range(args.runs):
            for q in QUESTIONS:
                res = await search_context(kg.backend, kg.embedder, q, max_tokens=s.context_max_tokens)
                times.append(res.latency_ms)
        times.sort()
        p95 = times[int(len(times) * 0.95) - 1]
        print(
            f"{len(times)} requêtes · médiane {statistics.median(times):.0f} ms · p95 {p95:.0f} ms · max {times[-1]:.0f} ms"
        )
        print("OK (< 1 s)" if p95 < 1000 else "TROP LENT : ne pas passer à la phase suivante")
    finally:
        await kg.backend.close()


if __name__ == "__main__":
    asyncio.run(main())
