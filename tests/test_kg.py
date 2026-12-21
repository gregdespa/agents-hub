import json
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
import respx

from kg.chunk import approx_tokens, chunk_text, dedupe, text_hash
from kg.collect.conversations import collect_conversations
from kg.collect.markdown import collect_markdown
from kg.embed import EmbeddingCache, OllamaEmbedder
from kg.fallback_ingest import extraction_rules, parse_extraction, run
from kg.graph import new_batch
from kg.neo4j_backend import schema_statements
from kg.retrieve import search_context
from kg.types import EntityIn, EpisodeIn, RelationIn, entity_key

from .conftest import seed_demo

# Découpage


def test_chunk_sizes_and_dedupe():
    para = "Phrase de test pour le découpage des notes. " * 20  # ~220 jetons
    chunks = chunk_text("\n\n".join([para] * 6))
    assert all(approx_tokens(c) <= 500 for c in chunks)
    assert all(approx_tokens(c) >= 300 for c in chunks[:-1])
    assert len(dedupe(chunks + chunks)) == len(set(map(text_hash, chunks)))


def test_chunk_splits_huge_paragraph():
    chunks = chunk_text("mot " * 3000)
    assert len(chunks) > 1 and all(approx_tokens(c) <= 500 for c in chunks)


def test_entity_key_normalizes():
    assert entity_key("  Grégoire  DESPARAIN ") == "gregoire-desparain"
    assert entity_key("ShakeUp!") == "shakeup"


# Embeddings


@respx.mock
async def test_ollama_embedder_uses_cache(tmp_path):
    route = respx.post("http://ollama:11434/api/embed").mock(
        side_effect=lambda req: httpx.Response(
            200, json={"embeddings": [[0.1, 0.2, 0.3]] * len(json.loads(req.content)["input"])}
        )
    )
    emb = OllamaEmbedder("http://ollama:11434", dim=3, batch=2, cache=EmbeddingCache(tmp_path / "c.db"))
    first = await emb.embed(["a", "b", "c"])
    assert len(first) == 3 and route.call_count == 2  # lots de 2
    await emb.embed(["a", "b", "c"])
    assert route.call_count == 2  # tout vient du cache


@respx.mock
async def test_ollama_embedder_rejects_wrong_dimension():
    respx.post("http://ollama:11434/api/embed").mock(
        return_value=httpx.Response(200, json={"embeddings": [[0.1]]})
    )
    emb = OllamaEmbedder("http://ollama:11434", dim=3)
    with pytest.raises(ValueError):
        await emb.embed(["a"])


# Écriture


async def test_episodes_are_deduplicated(kg):
    ep = EpisodeIn(source="note:x", date=datetime.now(UTC), text="Un texte assez court.")
    assert len(await kg.add_episode(ep)) == 1
    assert await kg.add_episode(ep) == []
    assert len(await kg.pending_episodes(10)) == 1


async def test_alias_resolves_to_same_entity(kg):
    await seed_demo(kg)
    res = await kg.upsert_entities([EntityIn(name="shakeup", type="organization")], new_batch("t"), "t")
    assert res[0]["created"] is False and res[0]["key"] == "shakeup-solutions"


async def test_relation_requires_known_entities(kg):
    await seed_demo(kg)
    res = await kg.upsert_relations(
        [RelationIn(source="Inconnu", target="Hapaxio", type="works_on")], "b", "t"
    )
    assert res[0]["ok"] is False and "inconnue" in res[0]["error"]


async def test_merge_moves_relations_and_aliases(kg):
    await seed_demo(kg)
    batch = new_batch("t")
    await kg.upsert_entities([EntityIn(name="G. Desparain", type="person")], batch, "t")
    await kg.upsert_relations(
        [RelationIn(source="G. Desparain", target="Lille", type="located_in")], batch, "t"
    )
    out = await kg.merge_entities("Grégoire Desparain", "G. Desparain", batch, "t")
    assert out["ok"] and out["moved_relations"] == 1
    ent = await kg.get_entity("G. Desparain")  # l'ancien nom est devenu un alias
    assert ent["name"] == "Grégoire Desparain"
    assert any(r["target"] == "Lille" for r in ent["relations"])


async def test_undo_batch_restores_previous_state(kg):
    await seed_demo(kg)
    before = await kg.backend.stats()
    batch = new_batch("ingest")
    await kg.upsert_entities(
        [
            EntityIn(name="Nouvelle Entité", type="concept"),
            EntityIn(name="Hapaxio", type="project", summary="Résumé faux."),
        ],
        batch,
        "routine",
    )
    await kg.upsert_relations(
        [RelationIn(source="Nouvelle Entité", target="Hapaxio", type="related_to")], batch, "routine"
    )
    await kg.write_summary("projet:nouveau", "texte", batch, "routine")
    eps = await kg.pending_episodes(10)
    await kg.mark_processed([e["id"] for e in eps], batch, "routine")

    counts = await kg.undo_batch(batch)
    assert counts["entities"] == 2 and counts["relations"] == 1 and counts["summaries"] == 1
    after = await kg.backend.stats()
    assert after == before
    assert (await kg.get_entity("Hapaxio"))["summary"].startswith("Équipe d'agents")


# Lecture


async def test_search_context_finds_relevant_facts_fast(kg):
    await seed_demo(kg)
    res = await search_context(
        kg.backend, kg.embedder, "Où en est le projet Hapaxio et ses outils ?", max_tokens=1500
    )
    assert "Hapaxio" in res.text
    assert "Hapaxio —uses→ Neo4j" in res.text  # expansion par le graphe
    assert res.text.splitlines()[0].startswith("- [synthèse projet:hapaxio")  # synthèse en priorité
    assert res.latency_ms < 1000
    assert res.context_tokens <= 1500


async def test_search_context_respects_token_budget(kg):
    await seed_demo(kg)
    res = await search_context(kg.backend, kg.embedder, "ShakeUp prospection Lille", max_tokens=60)
    assert res.context_tokens <= 60 and res.kg_hits >= 1


async def test_closed_facts_are_hidden(kg):
    await seed_demo(kg)
    yesterday = date.today() - timedelta(days=1)
    await kg.upsert_relations(
        [RelationIn(source="Hapaxio", target="Neo4j", type="uses", valid_to=yesterday)], new_batch("t"), "t"
    )
    res = await search_context(kg.backend, kg.embedder, "Hapaxio outils Neo4j")
    assert "Hapaxio —uses→ Neo4j" not in res.text


async def test_search_context_on_empty_graph(kg):
    res = await search_context(kg.backend, kg.embedder, "rien")
    assert res.kg_hits == 0 and "aucun contexte" in res.text


async def test_latency_with_larger_graph(kg):
    from kg.bench import synthetic

    await synthetic(kg, 400)
    res = await search_context(kg.backend, kg.embedder, "projet client agent graphe")
    assert res.latency_ms < 1000


# Schéma Neo4j


def test_schema_statements_inject_dimension():
    stmts = schema_statements(1024)
    assert len(stmts) == 14
    assert all("$dim" not in s for s in stmts)
    assert sum("vector.dimensions`: 1024" in s for s in stmts) == 4


# Pages


async def test_pages_write_append_search_and_undo(kg):
    r = await kg.write_page(
        "hackathons", "Hackathons", "# Hackathons\n\n- Mistral x ClickHouse : finaliste", "b1", "claude"
    )
    assert r["created"] is True
    await kg.append_to_page("hackathons", "Junction : 2e place", "2026-12-20", "b2", "claude")
    page = await kg.get_page("hackathons")
    assert page["text"].endswith("- 2026-12-20 : Junction : 2e place\n")
    await kg.append_to_page("cv", "Stage chez Acme", "2026-12-21", "b2", "claude", title="Mises à jour du CV")
    assert [p["slug"] for p in await kg.list_pages()] == ["cv", "hackathons"]
    assert (await kg.get_page("cv"))["title"] == "Mises à jour du CV"

    res = await search_context(kg.backend, kg.embedder, "hackathon Mistral ClickHouse finaliste")
    assert any(f.kind == "page" and "hackathons" in f.text for f in res.facts)

    await kg.undo_batch("b2")  # retire l'ajout et la page cv
    assert "Junction" not in (await kg.get_page("hackathons"))["text"]
    assert await kg.get_page("cv") is None
    await kg.undo_batch("b1")
    assert await kg.list_pages() == []
    res = await search_context(kg.backend, kg.embedder, "hackathon Mistral ClickHouse finaliste")
    assert not any(f.kind == "page" for f in res.facts)


async def test_long_page_is_chunked(kg):
    text = "\n\n".join(
        f"## Section {i}\n" + ("Projet agents IA et knowledge graph. " * 60) for i in range(12)
    )
    await kg.write_page("projets", "Projets", text, "b", "claude")
    chunks = [c for c in kg.backend.page_chunks.values() if c["page"] == "projets"]
    assert len(chunks) > 3 and (await kg.get_page("projets"))["text"] == text


# Collecteurs


def test_collect_markdown(tmp_path):
    (tmp_path / "a.md").write_text("# Note\n\nContenu.")
    (tmp_path / ".obsidian").mkdir()
    (tmp_path / ".obsidian" / "b.md").write_text("ignoré")
    docs = list(collect_markdown(tmp_path))
    assert [d.source for d in docs] == ["note:a.md"]


def test_collect_conversations_export_and_chatgpt(tmp_path):
    data = [
        {
            "uuid": "c1",
            "name": "Plan",
            "updated_at": "2026-12-01T10:00:00Z",
            "chat_messages": [
                {"sender": "human", "text": "Bonjour"},
                {"sender": "assistant", "text": "Salut"},
            ],
        },
        {
            "id": "g1",
            "title": "GPT",
            "update_time": 1796000000,
            "mapping": {
                "a": {
                    "message": {
                        "author": {"role": "user"},
                        "content": {"parts": ["Question"]},
                        "create_time": 1,
                    }
                }
            },
        },
    ]
    f = tmp_path / "conv.json"
    f.write_text(json.dumps(data))
    docs = list(collect_conversations(f))
    assert [d.source for d in docs] == ["conversation:export:c1", "conversation:chatgpt:g1"]
    assert "Moi : Bonjour" in docs[0].text


# Ingestion de secours


def test_extraction_rules_are_shared_with_routine():
    rules = extraction_rules()
    assert "works_on" in rules and "Types autorisés" in rules


def test_parse_extraction_drops_invalid_items_only():
    raw = json.dumps(
        {
            "entities": [{"name": "A", "type": "project"}, {"name": "B", "type": "inventé"}],
            "relations": [
                {"source": "A", "target": "A", "type": "uses"},
                {"source": "A", "target": "B", "type": "aime"},
            ],
        }
    )
    ents, rels, errors = parse_extraction(raw)
    assert len(ents) == 1 and len(rels) == 1 and len(errors) == 2


@respx.mock
async def test_fallback_waits_then_ingests(kg):
    await kg.add_episode(
        EpisodeIn(source="note:x", date=datetime.now(UTC), text="Hapaxio utilise Neo4j."), chunk=False
    )
    assert (await run(kg, force=False, api_key="k", model="m"))["status"] == "waiting"

    ep = (await kg.pending_episodes(1))[0]
    content = json.dumps(
        {
            "entities": [
                {"name": "Hapaxio", "type": "project", "episode_ids": [ep["id"]]},
                {"name": "Neo4j", "type": "tool"},
            ],
            "relations": [{"source": "Hapaxio", "target": "Neo4j", "type": "uses", "episode_id": ep["id"]}],
        }
    )
    respx.post("https://api.mistral.ai/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": content}}]})
    )
    out = await run(kg, force=True, api_key="k", model="m")
    assert out["status"] == "done" and out["entities"] == 2 and out["relations"] == 1 and out["episodes"] == 1
    assert await kg.pending_episodes(10) == []
