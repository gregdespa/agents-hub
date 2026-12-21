"""Ingestion de secours avec Mistral Medium, lancée par cron sur le VPS (infra/crontab).

Ne fait rien tant que les routines de la nuit suivent : il n'agit que si des épisodes attendent depuis
plus de FALLBACK_AFTER_HOURS (48 h par défaut). Même extraction que la routine : le bloc « Extraction » de
routines/ingestion.md est envoyé tel quel au modèle.

  uv run python -m kg.fallback_ingest            # vérifie l'âge puis ingère au besoin
  uv run python -m kg.fallback_ingest --force    # ingère tout de suite
"""

import argparse
import asyncio
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from pydantic import ValidationError

from .factory import build_graph
from .graph import KnowledgeGraph
from .types import MAX_BATCH, EntityIn, RelationIn

ROUTINE = Path(__file__).resolve().parent.parent / "routines" / "ingestion.md"
MISTRAL_URL = "https://api.mistral.ai/v1/chat/completions"


def extraction_rules(path: Path = ROUTINE) -> str:
    text = path.read_text(encoding="utf-8")
    start, end = text.index("<!-- extraction:start -->"), text.index("<!-- extraction:end -->")
    return text[start + len("<!-- extraction:start -->") : end].strip()


def build_messages(episodes: list[dict], rules: str) -> list[dict]:
    blocks = "\n\n".join(
        f'<episode id="{e["id"]}" source="{e["source"]}" date="{e["date"][:10]}">\n{e["text"]}\n</episode>'
        for e in episodes
    )
    return [
        {
            "role": "system",
            "content": "Tu extrais des entités et des relations pour un knowledge graph personnel. "
            "Réponds uniquement par un objet JSON au format demandé.\n\n" + rules,
        },
        {"role": "user", "content": f"Épisodes à traiter :\n\n{blocks}"},
    ]


def parse_extraction(raw: str) -> tuple[list[EntityIn], list[RelationIn], list[str]]:
    """Valide la réponse du modèle élément par élément : un élément invalide est écarté, pas le lot."""
    errors: list[str] = []
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as e:
        return [], [], [f"JSON invalide : {e}"]
    entities, relations = [], []
    for item in data.get("entities", [])[: MAX_BATCH * 2]:
        try:
            entities.append(EntityIn.model_validate(item))
        except ValidationError as e:
            errors.append(f"entité écartée : {e.errors()[0]['msg']}")
    for item in data.get("relations", [])[: MAX_BATCH * 2]:
        try:
            relations.append(RelationIn.model_validate(item))
        except ValidationError as e:
            errors.append(f"relation écartée : {e.errors()[0]['msg']}")
    return entities, relations, errors


async def call_mistral(messages: list[dict], api_key: str, model: str, client: httpx.AsyncClient) -> str:
    res = await client.post(
        MISTRAL_URL,
        headers={"Authorization": f"Bearer {api_key}"},
        json={
            "model": model,
            "messages": messages,
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
        },
    )
    res.raise_for_status()
    return res.json()["choices"][0]["message"]["content"]


async def run(
    kg: KnowledgeGraph,
    *,
    force: bool,
    api_key: str,
    model: str,
    limit: int = 40,
    per_call: int = 10,
    after_hours: float = 48,
    client: httpx.AsyncClient | None = None,
) -> dict:
    age = await kg.backend.oldest_pending_age_hours()
    if age is None:
        return {"status": "nothing"}
    if not force and age < after_hours:
        return {"status": "waiting", "oldest_hours": round(age, 1)}

    batch = f"fallback-{datetime.now(ZoneInfo('Europe/Paris')):%Y-%m-%d}"
    rules = extraction_rules()
    episodes = await kg.pending_episodes(limit)
    totals = {"status": "done", "batch": batch, "episodes": 0, "entities": 0, "relations": 0, "errors": []}
    owns = client is None
    client = client or httpx.AsyncClient(timeout=120)
    try:
        for i in range(0, len(episodes), per_call):
            group = episodes[i : i + per_call]
            raw = await call_mistral(build_messages(group, rules), api_key, model, client)
            entities, relations, errors = parse_extraction(raw)
            totals["errors"].extend(errors)
            for j in range(0, len(entities), MAX_BATCH):
                totals["entities"] += len(
                    await kg.upsert_entities(entities[j : j + MAX_BATCH], batch, "fallback")
                )
            for j in range(0, len(relations), MAX_BATCH):
                res = await kg.upsert_relations(relations[j : j + MAX_BATCH], batch, "fallback")
                totals["relations"] += sum(1 for r in res if r["ok"])
                totals["errors"].extend(r["error"] for r in res if not r["ok"])
            totals["episodes"] += await kg.mark_processed([e["id"] for e in group], batch, "fallback")
    finally:
        if owns:
            await client.aclose()
    return totals


async def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--force", action="store_true")
    args = p.parse_args()
    api_key = os.environ.get("MISTRAL_API_KEY")
    if not api_key:
        sys.exit("MISTRAL_API_KEY manquant")
    kg = build_graph()
    try:
        out = await run(
            kg,
            force=args.force,
            api_key=api_key,
            model=os.environ.get("MISTRAL_MEDIUM_MODEL", "mistral-medium-latest"),
            after_hours=float(os.environ.get("FALLBACK_AFTER_HOURS", "48")),
        )
        print(json.dumps(out, ensure_ascii=False))
    finally:
        await kg.backend.close()


if __name__ == "__main__":
    asyncio.run(main())
