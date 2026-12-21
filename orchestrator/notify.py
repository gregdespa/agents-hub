"""Notifications dans l'app : enregistrées en SQLite (panneau de notifications) et poussées en Web Push (VAPID)
vers les appareils abonnés. Aucun service tiers en dehors du service push du navigateur.

Types : approval (validation demandée), agent (exécution planifiée terminée ou en échec), brief, cost.
"""

import asyncio
import json
import logging
from collections.abc import Callable
from typing import Any

from .store import Store

log = logging.getLogger(__name__)

PushSender = Callable[..., Any]  # signature de pywebpush.webpush


def _default_sender() -> PushSender:
    from pywebpush import webpush

    return webpush


def _status(exc: Exception) -> int | None:
    response = getattr(exc, "response", None)
    return getattr(response, "status_code", None)


class Notifier:
    def __init__(
        self,
        store: Store,
        vapid_public_key: str = "",
        vapid_private_key: str = "",
        vapid_subject: str = "",
        sender: PushSender | None = None,
    ):
        self.store = store
        self.public_key = vapid_public_key
        self.private_key = vapid_private_key
        self.subject = vapid_subject or "mailto:admin@example.com"
        self._sender = sender

    @property
    def push_enabled(self) -> bool:
        return bool(self.public_key and self.private_key)

    async def notify(
        self, kind: str, title: str, body: str, url: str = "/", extra: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        item = await self.store.add_notification(kind, title, body, url)
        if self.push_enabled:
            await self.push(
                {
                    "title": title,
                    "body": body[:300],
                    "url": url,
                    "tag": f"{kind}-{item['id']}",
                    **(extra or {}),
                }
            )
        return item

    async def push(self, payload: dict[str, Any]) -> int:
        """Envoie à chaque appareil abonné ; supprime les abonnements expirés (404, 410). Renvoie le nombre d'envois."""
        sender = self._sender or _default_sender()
        data = json.dumps(payload, ensure_ascii=False)
        sent = 0
        for sub in await self.store.subscriptions():
            try:
                await asyncio.to_thread(
                    sender,
                    subscription_info=sub,
                    data=data,
                    vapid_private_key=self.private_key,
                    vapid_claims={"sub": self.subject},
                    ttl=24 * 3600,
                )
                sent += 1
            except Exception as e:  # noqa: BLE001 - un appareil en échec ne bloque pas les autres
                if _status(e) in (404, 410):
                    await self.store.remove_subscription(sub["endpoint"])
                    log.info("abonnement push expiré supprimé")
                else:
                    log.warning("Web Push en échec (%s, statut %s)", type(e).__name__, _status(e))
        return sent

    # Raccourcis utilisés par l'orchestrateur

    async def text(self, title: str, message: str) -> None:
        await self.notify("cost", title, message, "/?view=usage")

    async def approval(self, a: dict[str, Any]) -> None:
        await self.notify(
            "approval",
            f"Validation demandée · {a['agent']}",
            f"{a['connector']}:{a['tool']} — {a['summary'][:240]}",
            f"/?approval={a['id']}",
            # Boutons de la notification (Android, ordinateur) : décision sans ouvrir l'app. Absents sur iPhone.
            extra={
                "approval": a["id"],
                "actions": [
                    {"action": "approve", "title": "Valider"},
                    {"action": "reject", "title": "Refuser"},
                ],
            },
        )
