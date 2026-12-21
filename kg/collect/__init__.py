"""Collecteurs : un par source. Chacun écrit des Episode avec processed=false, sans LLM.

La routine d'ingestion de la nuit (routines/ingestion.md) en extrait ensuite entités et relations.
"""

from dataclasses import dataclass
from datetime import datetime


@dataclass
class RawDocument:
    source: str  # ex. "note:projets/hapaxio.md", "conversation:export:<id>", "github:owner/repo:README"
    date: datetime
    text: str
