"""search_context : sous-graphe pertinent pour une question, sans aucun appel LLM.

1. top-k vectoriel sur Entity, Summary, Episode et PageChunk (embedding local de la question) ;
2. expansion à 1 ou 2 sauts depuis les entités trouvées (et celles que mentionnent les épisodes trouvés) ;
3. classement simple : score vectoriel, fraîcheur, nombre de liens ;
4. sortie compacte : un fait par ligne, plafonnée à environ context_max_tokens.

RÈGLE : ce module ne doit jamais appeler de LLM (AGENTS.md). La lecture du graphe reste gratuite.
"""

import math
import time
from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from .backend import GraphBackend, Node
from .chunk import approx_tokens
from .embed import Embedder
from .types import Fact

TYPE_LABELS = {
    "person": "personne",
    "project": "projet",
    "organization": "organisation",
    "tool": "outil",
    "place": "lieu",
    "concept": "concept",
    "event": "événement",
    "document": "document",
}
FRESHNESS_DAYS = 90
HOP_DECAY = 0.6


@dataclass
class ContextResult:
    text: str
    facts: list[Fact] = field(default_factory=list)
    kg_hits: int = 0
    context_tokens: int = 0
    latency_ms: float = 0.0


def _age_days(iso: str | None, now: datetime) -> float:
    if not iso:
        return FRESHNESS_DAYS * 2
    try:
        dt = datetime.fromisoformat(iso)
    except ValueError:
        return FRESHNESS_DAYS * 2
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return max(0.0, (now - dt).total_seconds() / 86400)


def freshness(iso: str | None, now: datetime) -> float:
    return math.exp(-_age_days(iso, now) / FRESHNESS_DAYS)


def rank(vec_score: float, fresh: float, degree: int) -> float:
    # Le score vectoriel domine ; fraîcheur et centralité départagent.
    return 0.75 * vec_score + 0.15 * fresh + 0.10 * min(1.0, math.log1p(degree) / math.log(20))


def _short(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _day(iso: str | None) -> str:
    return (iso or "")[:10]


def _relation_line(r: Node, today: date) -> str | None:
    if r.get("valid_to") and r["valid_to"][:10] < today.isoformat():
        return None  # fait périmé : gardé dans le graphe, pas dans le contexte
    since = f" (depuis {r['valid_from'][:10]})" if r.get("valid_from") else ""
    conf = "" if (r.get("confidence") or 1) >= 0.7 else " [incertain]"
    return f"{r['source_name']} —{r['type']}→ {r['target_name']}{since}{conf}"


async def search_context(
    backend: GraphBackend,
    embedder: Embedder,
    question: str,
    k: int = 8,
    hops: int = 2,
    max_tokens: int = 1500,
    now: datetime | None = None,
) -> ContextResult:
    started = time.perf_counter()
    now = now or datetime.now(UTC)
    vec = (await embedder.embed([question]))[0]

    entity_hits = await backend.vector_search("Entity", vec, k)
    summary_hits = await backend.vector_search("Summary", vec, max(2, k // 3))
    episode_hits = await backend.vector_search("Episode", vec, k)
    page_hits = await backend.vector_search("PageChunk", vec, max(2, k // 2))

    # Entités de départ : trouvées directement, ou mentionnées par un épisode pertinent (score atténué).
    seeds: dict[str, float] = {e["key"]: s for e, s in entity_hits}
    good_episodes = [ep for ep, s in episode_hits if s > 0.2]
    episode_score = {ep["id"]: s for ep, s in episode_hits}
    for ent in await backend.entities_for_episodes([ep["id"] for ep in good_episodes]):
        best = max(episode_score.get(ep["id"], 0) for ep in good_episodes)
        seeds.setdefault(ent["key"], best * HOP_DECAY)
        if not any(e["key"] == ent["key"] for e, _ in entity_hits):
            entity_hits.append((ent, best * HOP_DECAY))

    relations = await backend.neighborhood(list(seeds), hops, limit=k * 6) if seeds else []
    degrees = await backend.degrees(list(seeds))

    facts: list[Fact] = []
    for s, score in summary_hits:
        facts.append(
            Fact(
                kind="summary",
                text=f"[synthèse {s['scope']} · {_day(s.get('updated_at'))}] {_short(s['text'], 600)}",
                score=rank(score, freshness(s.get("updated_at"), now), 10) + 0.1,  # injectée en priorité
            )
        )
    for c, score in page_hits:
        if score <= 0.2:
            continue
        facts.append(
            Fact(
                kind="page",
                text=f"[page {c['page']} · {_day(c.get('updated_at'))}] {_short(c['text'], 500)}",
                # Écrites à la main : comptées comme fraîches, un cran sous les synthèses.
                score=rank(score, max(0.5, freshness(c.get("updated_at"), now)), 5) + 0.05,
            )
        )
    for e, score in entity_hits:
        label = TYPE_LABELS.get(e["type"], e["type"])
        summary = f" : {_short(e['summary'], 220)}" if e.get("summary") else ""
        facts.append(
            Fact(
                kind="entity",
                text=f"{e['name']} ({label}){summary}",
                score=rank(score, freshness(e.get("updated_at"), now), degrees.get(e["key"], 0)),
            )
        )
    today = now.date()
    for r in relations:
        line = _relation_line(r, today)
        if not line:
            continue
        parent = max(seeds.get(r["source"], 0), seeds.get(r["target"], 0))
        decay = HOP_DECAY ** max(0, r.get("hop", 1) - 1)
        facts.append(
            Fact(
                kind="relation",
                text=line,
                score=rank(parent * decay, freshness(r.get("updated_at"), now), 1)
                * (r.get("confidence") or 0.8),
            )
        )
    for ep, score in episode_hits:
        if score <= 0.2:
            continue
        facts.append(
            Fact(
                kind="episode",
                text=f"[{ep['source']} · {_day(ep['date'])}] {_short(ep['text'], 260)}",
                score=rank(score, freshness(ep["date"], now), 0) * 0.9,
            )
        )

    facts.sort(key=lambda f: f.score, reverse=True)
    lines: list[str] = []
    kept: list[Fact] = []
    seen: set[str] = set()
    used = 0
    for f in facts:
        if f.text in seen:
            continue
        cost = approx_tokens(f.text) + 1
        if used + cost > max_tokens:
            continue
        seen.add(f.text)
        lines.append(f"- {f.text}")
        kept.append(f)
        used += cost

    text = "\n".join(lines) if lines else "(aucun contexte pertinent dans le graphe)"
    return ContextResult(
        text=text,
        facts=kept,
        kg_hits=len(kept),
        context_tokens=used,
        latency_ms=(time.perf_counter() - started) * 1000,
    )
