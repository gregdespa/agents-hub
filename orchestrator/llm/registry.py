"""Alias de modèles utilisés dans les YAML d'agents et le routeur -> (client, identifiant du modèle).

Uniquement Mistral : Small pour le routeur et les demandes simples, Medium pour les moyennes, Large pour les
difficiles.
"""

from dataclasses import dataclass

from ..config import Settings
from .base import LLMClient, LLMError
from .mistral import MistralClient

# Ordre de montée en gamme selon la difficulté.
LADDER = ["mistral-small", "mistral-medium", "mistral-large"]
ALIASES = tuple(LADDER)
DIFFICULTY_MODEL = {"simple": "mistral-small", "moyenne": "mistral-medium", "difficile": "mistral-large"}
# Repli quand un modèle échoue ou que le plafond est atteint : on descend d'un cran.
FALLBACK = {"mistral-large": "mistral-medium", "mistral-medium": "mistral-small"}


@dataclass
class Resolved:
    alias: str
    model: str
    provider: str = "mistral"


def resolve(alias: str, s: Settings) -> Resolved:
    table = {
        "mistral-small": s.mistral_small_model,
        "mistral-medium": s.mistral_medium_model,
        "mistral-large": s.mistral_large_model,
    }
    if alias not in table:
        raise LLMError(f"modèle inconnu : {alias} (valeurs : {', '.join(ALIASES)})")
    return Resolved(alias, table[alias])


def level(alias: str) -> int:
    return LADDER.index(alias)


class Clients:
    """Client Mistral construit à la demande (une doublure peut être injectée dans les tests)."""

    def __init__(self, s: Settings, mistral: LLMClient | None = None):
        self.s = s
        self._mistral = mistral
        self._injected = mistral is not None

    def available(self, provider: str = "mistral") -> bool:
        return provider == "mistral" and (self._mistral is not None or bool(self.s.mistral_api_key))

    def get(self, provider: str = "mistral") -> LLMClient:
        if provider != "mistral":
            raise LLMError(f"fournisseur inconnu : {provider}")
        self._mistral = self._mistral or MistralClient(self.s.mistral_api_key, self.s.mistral_base_url)
        return self._mistral

    def reset(self) -> None:
        """Reconstruit le client à la prochaine demande (clé changée depuis l'app)."""
        if not self._injected:
            self._mistral = None
