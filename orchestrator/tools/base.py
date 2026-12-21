from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

# Contenu d'un résultat d'outil : texte, ou liste de parties (texte et images) au format neutre.
Content = str | list[dict[str, Any]]


@dataclass
class ToolOutput:
    content: Content
    is_error: bool = False


@dataclass
class Tool:
    name: str  # nom vu par le modèle : [a-zA-Z0-9_-]{1,64}
    source: str  # builtin, kg ou nom du connecteur
    remote_name: str  # nom chez la source
    description: str
    parameters: dict[str, Any]
    call: Callable[[dict[str, Any]], Awaitable[ToolOutput]]
    gated: bool = False  # action extérieure : soumise à la validation de Grégoire
    meta: dict[str, Any] = field(default_factory=dict)

    @property
    def qualified(self) -> str:
        return f"{self.source}:{self.remote_name}"


MAX_RESULT_CHARS = 24_000


def clip(text: str, limit: int = MAX_RESULT_CHARS) -> str:
    return text if len(text) <= limit else text[:limit] + f"\n\n(résultat tronqué à {limit} caractères)"
