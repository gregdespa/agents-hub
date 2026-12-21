"""Estimation du coût d'un appel Mistral (USD par million de jetons, converti en euros).

Tarifs relevés le 2026-12-07 sur les fiches modèles de docs.mistral.ai :
- Mistral Large 4 (mistral-large-4-0, alias mistral-large) : 0,70 $ en entrée, 0,07 $ en entrée cachée,
  2,10 $ en sortie (https://docs.mistral.ai/models/mistral-large-4-0).
- Mistral Small 4 (mistral-small-4-0-26-03, alias mistral-small-2603 et mistral-small-latest) : 0,15 $ / 0,60 $
  (https://docs.mistral.ai/models/mistral-small-4-0-26-03).
- Mistral Medium 3.5 (mistral-medium-latest) : modèle déprécié depuis le 31 octobre 2026, sans tarif publié sur sa
  fiche ; 0,40 $ / 2,00 $ est le dernier tarif connu de Medium 3, à vérifier.

Ce n'est qu'une estimation : les factures font foi.
"""

from dataclasses import dataclass

from .base import Usage


@dataclass(frozen=True)
class Rates:
    input: float
    output: float
    cache_read: float = 0.0


LARGE = Rates(0.7, 2.1, 0.07)
SMALL = Rates(0.15, 0.6)
MEDIUM = Rates(0.4, 2.0)

RATES: dict[str, Rates] = {
    "mistral-large-4-0": LARGE,
    "mistral-large": LARGE,
    "mistral-large-latest": LARGE,
    "mistral-small-4-0-26-03": SMALL,
    "mistral-small-2603": SMALL,
    "mistral-small-latest": SMALL,
    "mistral-medium-latest": MEDIUM,
    "mistral-medium-3-5-26-04": MEDIUM,
}
UNKNOWN = Rates(2.0, 6.0, 0.2)  # modèle inconnu : on surestime plutôt que l'inverse


def cost_usd(model: str, usage: Usage) -> float:
    r = RATES.get(model, UNKNOWN)
    return (
        usage.tokens_in * r.input + usage.tokens_out * r.output + usage.cached_tokens * r.cache_read
    ) / 1_000_000


def cost_eur(model: str, usage: Usage, usd_to_eur: float) -> float:
    return cost_usd(model, usage) * usd_to_eur
