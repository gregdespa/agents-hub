"""Types fermés du graphe et formats d'échange (utilisés par le serveur MCP et les routines)."""

import re
import unicodedata
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

# Liste fermée : la routine d'ingestion ne peut pas inventer de type (routines/ingestion.md la recopie).
ENTITY_TYPES = ("person", "project", "organization", "tool", "place", "concept", "event", "document")
EntityType = Literal["person", "project", "organization", "tool", "place", "concept", "event", "document"]

RELATION_TYPES = (
    "works_on",  # personne -> projet
    "member_of",  # personne -> organisation
    "knows",  # personne -> personne
    "client_of",  # organisation/personne -> organisation/projet
    "uses",  # projet/personne -> outil
    "depends_on",  # projet -> projet/outil
    "part_of",  # entité -> entité englobante
    "located_in",  # entité -> lieu
    "about",  # document/événement -> sujet
    "participates_in",  # personne -> événement
    "owns",  # personne/organisation -> projet/outil
    "related_to",  # dernier recours
)
RelationType = Literal[
    "works_on",
    "member_of",
    "knows",
    "client_of",
    "uses",
    "depends_on",
    "part_of",
    "located_in",
    "about",
    "participates_in",
    "owns",
    "related_to",
]

MAX_BATCH = 50
MAX_NAME = 120
MAX_SUMMARY = 1200
MAX_EPISODE_TEXT = 200_000
MAX_PAGE_TEXT = 100_000  # page markdown (hackathons, CV, projets…), découpée et indexée à l'écriture
PAGE_SLUG = r"^[a-z0-9][a-z0-9-]{0,59}$"  # texte brut, découpé ensuite en morceaux de 300 à 500 jetons


def entity_key(name: str) -> str:
    """Clé d'identité d'une entité : minuscules, sans accents ni ponctuation superflue."""
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()
    return re.sub(r"\s+", "-", text)


class EntityIn(BaseModel):
    name: str = Field(min_length=1, max_length=MAX_NAME)
    type: EntityType
    summary: str = Field(default="", max_length=MAX_SUMMARY)
    aliases: list[str] = Field(default_factory=list, max_length=10)
    # Épisodes d'où l'entité a été extraite : relations (Episode)-[:MENTIONS]->(Entity).
    episode_ids: list[str] = Field(default_factory=list, max_length=MAX_BATCH)

    @field_validator("name")
    @classmethod
    def _name_has_key(cls, v: str) -> str:
        if not entity_key(v):
            raise ValueError("nom sans lettre ni chiffre")
        return v.strip()

    @field_validator("aliases")
    @classmethod
    def _aliases(cls, v: list[str]) -> list[str]:
        return [a.strip()[:MAX_NAME] for a in v if a.strip() and entity_key(a)]


class RelationIn(BaseModel):
    source: str = Field(min_length=1, max_length=MAX_NAME)
    target: str = Field(min_length=1, max_length=MAX_NAME)
    type: RelationType
    valid_from: date | None = None
    # Un fait périmé reçoit un valid_to au lieu d'être effacé.
    valid_to: date | None = None
    confidence: float = Field(default=0.8, ge=0, le=1)
    episode_id: str | None = None


class EpisodeIn(BaseModel):
    source: str = Field(min_length=1, max_length=200)
    date: datetime
    text: str = Field(min_length=1, max_length=MAX_EPISODE_TEXT)


class Fact(BaseModel):
    """Une ligne de contexte renvoyée aux agents."""

    kind: Literal["summary", "page", "entity", "relation", "episode"]
    text: str
    score: float
