from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class KGSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = ""
    neo4j_database: str = "neo4j"

    ollama_url: str = "http://localhost:11434"
    embed_model: str = "bge-m3"
    embed_dim: int = 1024
    embed_batch: int = 32
    embed_cache_path: Path = Path("data/cache/embeddings.db")

    # Budget du contexte renvoyé par search_context (jetons estimés à 4 caractères).
    context_max_tokens: int = 1500


@lru_cache
def get_settings() -> KGSettings:
    return KGSettings()
