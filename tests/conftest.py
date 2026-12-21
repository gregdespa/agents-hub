import os
from datetime import UTC, datetime, timedelta

import pytest

from kg.backend import MemoryBackend
from kg.embed import HashingEmbedder
from kg.graph import KnowledgeGraph, new_batch
from kg.types import EntityIn, EpisodeIn, RelationIn

os.environ.setdefault("KG_BACKEND", "memory")
os.environ.setdefault("KG_FAKE_EMBEDDINGS", "1")


@pytest.fixture
def kg() -> KnowledgeGraph:
    return KnowledgeGraph(MemoryBackend(), HashingEmbedder(dim=256))


async def seed_demo(kg: KnowledgeGraph) -> dict:
    """Jeu de données fictif : quelques projets, personnes, outils et notes."""
    now = datetime.now(UTC)
    ep_ids = []
    notes = [
        (
            "note:hapaxio.md",
            now - timedelta(days=2),
            "Hapaxio : dashboard Next.js et huit agents. Déployé sur Vercel. "
            "Prochaine étape : brancher le knowledge graph Neo4j et les routines de nuit.",
        ),
        (
            "note:shakeup.md",
            now - timedelta(days=10),
            "ShakeUp Solutions : prospection des clubs sportifs dans les "
            "Hauts-de-France. Rendez-vous avec Camille Martin du club de Lille le 12 décembre.",
        ),
        (
            "note:etudes.md",
            now - timedelta(days=40),
            "Double diplôme Georgia Tech : dossier DRIPA à rendre avant le "
            "15 janvier. Partiels de mathématiques en février.",
        ),
        (
            "note:sport.md",
            now - timedelta(days=120),
            "Programme de musculation trois fois par semaine, course le dimanche.",
        ),
    ]
    for source, date, text in notes:
        ep_ids += await kg.add_episode(EpisodeIn(source=source, date=date, text=text), chunk=False)

    batch = new_batch("test")
    await kg.upsert_entities(
        [
            EntityIn(
                name="Grégoire Desparain", type="person", summary="Étudiant et fondateur.", episode_ids=ep_ids
            ),
            EntityIn(
                name="Hapaxio",
                type="project",
                summary="Équipe d'agents IA personnelle, dashboard Next.js.",
                episode_ids=[ep_ids[0]],
            ),
            EntityIn(
                name="ShakeUp Solutions",
                type="organization",
                aliases=["ShakeUp"],
                summary="Entreprise de Grégoire, prospection des clubs sportifs.",
                episode_ids=[ep_ids[1]],
            ),
            EntityIn(
                name="Camille Martin",
                type="person",
                summary="Contact au club de Lille.",
                episode_ids=[ep_ids[1]],
            ),
            EntityIn(name="Neo4j", type="tool", summary="Base de données graphe avec index vectoriels."),
            EntityIn(
                name="Georgia Tech",
                type="organization",
                summary="Université du double diplôme.",
                episode_ids=[ep_ids[2]],
            ),
            EntityIn(name="Lille", type="place"),
        ],
        batch,
        "test",
    )
    await kg.upsert_relations(
        [
            RelationIn(source="Grégoire Desparain", target="Hapaxio", type="works_on", confidence=1),
            RelationIn(source="Grégoire Desparain", target="ShakeUp", type="owns", confidence=1),
            RelationIn(source="Hapaxio", target="Neo4j", type="uses", confidence=0.9),
            RelationIn(source="Camille Martin", target="Lille", type="located_in", confidence=0.9),
            RelationIn(source="Camille Martin", target="ShakeUp Solutions", type="client_of", confidence=0.6),
            RelationIn(
                source="Grégoire Desparain",
                target="Georgia Tech",
                type="member_of",
                valid_from=None,
                confidence=0.8,
            ),
        ],
        batch,
        "test",
    )
    await kg.write_summary(
        "projet:hapaxio", "Hapaxio est en ligne ; la suite est le knowledge graph.", batch, "test"
    )
    return {"batch": batch, "episodes": ep_ids}
