"""Plafond de dépense Mistral en code : au-delà, Mistral Large redescend sur Medium (Small et Medium continuent,
pour que l'app reste utilisable). Alerte dans l'app à 70 % du plafond mensuel, puis au plafond."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from .config import Settings
from .store import Store

Notifier = Callable[[str, str], Awaitable[None]]  # (titre, texte)


@dataclass
class Budget:
    day_eur: float
    month_eur: float
    day_cap: float
    month_cap: float

    @property
    def large_allowed(self) -> bool:
        return self.day_eur < self.day_cap and self.month_eur < self.month_cap


class SpendGuard:
    def __init__(self, store: Store, s: Settings, notify: Notifier | None = None):
        self.store = store
        self.s = s
        self.notify = notify

    async def budget(self) -> Budget:
        return Budget(
            day_eur=await self.store.spent("mistral", "day"),
            month_eur=await self.store.spent("mistral", "month"),
            day_cap=self.s.mistral_daily_cap_eur,
            month_cap=self.s.mistral_monthly_cap_eur,
        )

    async def large_allowed(self) -> bool:
        return (await self.budget()).large_allowed

    async def record(self, provider: str, model: str, agent: str, cost_eur: float) -> None:
        await self.store.record_spend(provider, model, agent, cost_eur)
        b = await self.budget()
        local = self.store._local()
        if b.month_eur >= self.s.alert_ratio * b.month_cap and await self.store.alert_once(
            f"mistral-70-{local:%Y-%m}"
        ):
            if self.notify:
                await self.notify(
                    "Alerte coût",
                    f"Mistral a consommé {b.month_eur:.2f} € ce mois-ci, soit {b.month_eur / b.month_cap:.0%} "
                    f"du plafond de {b.month_cap:.2f} €.",
                )
        if not b.large_allowed and await self.store.alert_once(f"mistral-cap-{local:%Y-%m-%d}"):
            if self.notify:
                await self.notify(
                    "Plafond atteint",
                    "Plafond de dépense Mistral atteint : les demandes difficiles passent sur Mistral Medium "
                    "jusqu'à demain (ou le mois prochain).",
                )
