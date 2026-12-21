"""Commandes du graphe.

uv run python -m kg.cli schema                       # contraintes et index vectoriels
uv run python -m kg.cli collect-notes ~/notes        # notes Markdown -> épisodes
uv run python -m kg.cli collect-conversations export.json
uv run python -m kg.cli collect-github owner/repo ...  (GITHUB_TOKEN facultatif)
uv run python -m kg.cli search "question"            # ce que verrait un agent
uv run python -m kg.cli stats
uv run python -m kg.cli undo <batch>                 # annule un lot d'écritures
"""

import argparse
import asyncio
import json
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path

from .collect import RawDocument
from .collect.conversations import collect_conversations
from .collect.github import collect_github
from .collect.markdown import collect_markdown
from .config import get_settings
from .factory import build_graph
from .graph import KnowledgeGraph
from .retrieve import search_context
from .types import EpisodeIn


async def ingest_documents(kg: KnowledgeGraph, docs: list[RawDocument]) -> tuple[int, int]:
    added = 0
    for doc in docs:
        added += len(
            await kg.add_episode(
                EpisodeIn(source=doc.source[:200], date=doc.date, text=doc.text[:100_000]), chunk=True
            )
        )
    return len(docs), added


def _since(days: int | None) -> datetime | None:
    return datetime.now(UTC) - timedelta(days=days) if days else None


async def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="kg")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("schema")
    n = sub.add_parser("collect-notes")
    n.add_argument("path", type=Path)
    n.add_argument("--since-days", type=int)
    c = sub.add_parser("collect-conversations")
    c.add_argument("path", type=Path)
    c.add_argument("--since-days", type=int)
    g = sub.add_parser("collect-github")
    g.add_argument("repos", nargs="+")
    s = sub.add_parser("search")
    s.add_argument("question")
    s.add_argument("-k", type=int, default=8)
    sub.add_parser("stats")
    u = sub.add_parser("undo")
    u.add_argument("batch")
    args = p.parse_args(argv)

    settings = get_settings()
    kg = build_graph(settings)
    try:
        if args.cmd == "schema":
            await kg.backend.ensure_schema(settings.embed_dim)
            print("Schéma appliqué.")
        elif args.cmd == "collect-notes":
            docs = list(collect_markdown(args.path, _since(args.since_days)))
            print("{} documents, {} nouveaux épisodes".format(*await ingest_documents(kg, docs)))
        elif args.cmd == "collect-conversations":
            docs = list(collect_conversations(args.path, _since(args.since_days)))
            print("{} conversations, {} nouveaux épisodes".format(*await ingest_documents(kg, docs)))
        elif args.cmd == "collect-github":
            docs = await collect_github(args.repos, os.environ.get("GITHUB_TOKEN"))
            print("{} documents, {} nouveaux épisodes".format(*await ingest_documents(kg, docs)))
        elif args.cmd == "search":
            res = await search_context(
                kg.backend, kg.embedder, args.question, k=args.k, max_tokens=settings.context_max_tokens
            )
            print(res.text)
            print(f"\n{res.kg_hits} faits, ~{res.context_tokens} jetons, {res.latency_ms:.0f} ms")
        elif args.cmd == "stats":
            print(json.dumps(await kg.backend.stats(), indent=2))
        elif args.cmd == "undo":
            print(json.dumps(await kg.undo_batch(args.batch), indent=2))
    finally:
        await kg.backend.close()


if __name__ == "__main__":
    asyncio.run(main())
