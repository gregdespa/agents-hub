"""Construction du graphe à partir de la configuration (.env)."""

import os

from .backend import GraphBackend, MemoryBackend
from .config import KGSettings, get_settings
from .embed import Embedder, EmbeddingCache, HashingEmbedder, OllamaEmbedder
from .graph import KnowledgeGraph


def build_embedder(settings: KGSettings | None = None) -> Embedder:
    s = settings or get_settings()
    # KG_FAKE_EMBEDDINGS=1 : développement sans Ollama (vecteurs hachés, recherche approximative).
    if os.environ.get("KG_FAKE_EMBEDDINGS") == "1":
        return HashingEmbedder(dim=s.embed_dim)
    return OllamaEmbedder(
        s.ollama_url, s.embed_model, s.embed_dim, s.embed_batch, cache=EmbeddingCache(s.embed_cache_path)
    )


def build_backend(settings: KGSettings | None = None) -> GraphBackend:
    s = settings or get_settings()
    if os.environ.get("KG_BACKEND") == "memory":
        return MemoryBackend()
    from .neo4j_backend import Neo4jBackend

    return Neo4jBackend(s.neo4j_uri, s.neo4j_user, s.neo4j_password, s.neo4j_database)


def build_graph(settings: KGSettings | None = None) -> KnowledgeGraph:
    s = settings or get_settings()
    return KnowledgeGraph(build_backend(s), build_embedder(s))
