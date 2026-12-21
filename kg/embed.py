"""Embeddings locaux (bge-m3 via Ollama) avec cache par empreinte du texte."""

import asyncio
import hashlib
import math
import re
import sqlite3
import struct
from pathlib import Path
from typing import Protocol

import httpx

from .chunk import text_hash


class Embedder(Protocol):
    dim: int

    async def embed(self, texts: list[str]) -> list[list[float]]: ...


def _pack(vec: list[float]) -> bytes:
    return struct.pack(f"{len(vec)}f", *vec)


def _unpack(blob: bytes) -> list[float]:
    return list(struct.unpack(f"{len(blob) // 4}f", blob))


class EmbeddingCache:
    """Cache SQLite : un même texte n'est jamais recalculé (clé = modèle + empreinte)."""

    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._db.execute("create table if not exists emb (key text primary key, vec blob not null)")
        self._lock = asyncio.Lock()

    def _key(self, model: str, text: str) -> str:
        return f"{model}:{text_hash(text)}"

    async def get_many(self, model: str, texts: list[str]) -> dict[int, list[float]]:
        async with self._lock:
            found: dict[int, list[float]] = {}
            for i, t in enumerate(texts):
                row = self._db.execute("select vec from emb where key = ?", (self._key(model, t),)).fetchone()
                if row:
                    found[i] = _unpack(row[0])
            return found

    async def put_many(self, model: str, pairs: list[tuple[str, list[float]]]) -> None:
        async with self._lock:
            self._db.executemany(
                "insert or replace into emb (key, vec) values (?, ?)",
                [(self._key(model, t), _pack(v)) for t, v in pairs],
            )
            self._db.commit()


class OllamaEmbedder:
    def __init__(
        self,
        url: str,
        model: str = "bge-m3",
        dim: int = 1024,
        batch: int = 32,
        cache: EmbeddingCache | None = None,
        client: httpx.AsyncClient | None = None,
    ):
        self.url = url.rstrip("/")
        self.model = model
        self.dim = dim
        self.batch = batch
        self.cache = cache
        self._client = client or httpx.AsyncClient(timeout=120)

    async def _call(self, texts: list[str]) -> list[list[float]]:
        res = await self._client.post(f"{self.url}/api/embed", json={"model": self.model, "input": texts})
        res.raise_for_status()
        vectors = res.json()["embeddings"]
        if len(vectors) != len(texts) or any(len(v) != self.dim for v in vectors):
            raise ValueError(
                f"Ollama : réponse inattendue ({len(vectors)} vecteurs, dimension attendue {self.dim})"
            )
        return vectors

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        cached = await self.cache.get_many(self.model, texts) if self.cache else {}
        missing = [i for i in range(len(texts)) if i not in cached]
        computed: dict[int, list[float]] = {}
        for start in range(0, len(missing), self.batch):
            idx = missing[start : start + self.batch]
            vectors = await self._call([texts[i] for i in idx])
            computed.update(zip(idx, vectors, strict=True))
        if self.cache and computed:
            await self.cache.put_many(self.model, [(texts[i], v) for i, v in computed.items()])
        return [cached.get(i) or computed[i] for i in range(len(texts))]

    async def aclose(self) -> None:
        await self._client.aclose()


class HashingEmbedder:
    """Embedder déterministe pour les tests et le développement sans Ollama (sac de mots haché).

    Deux textes qui partagent des mots ont des vecteurs proches : suffisant pour tester la recherche.
    """

    def __init__(self, dim: int = 256):
        self.dim = dim

    def _one(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        words = re.findall(r"\w+", text.lower())
        for w in words:
            if len(w) < 3:
                continue
            h = int.from_bytes(hashlib.md5(w.encode()).digest()[:4], "little")
            vec[h % self.dim] += 1.0
        norm = math.sqrt(sum(x * x for x in vec)) or 1.0
        return [x / norm for x in vec]

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._one(t) for t in texts]


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)
