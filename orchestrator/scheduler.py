"""Planification (fuseau Europe/Paris).

- Brief du matin à BRIEF_TIME : toujours actif (lit la synthèse brief:<date> écrite la nuit, sans LLM).
- Agents (champ `schedule` des YAML) : seulement avec SCHEDULER_ENABLED=true. Tant que hapaxio fait tourner ses
  agents, activer les deux doublerait chaque exécution.
Une exécution manquée de moins de 30 minutes (redémarrage) est rattrapée.
"""

import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

from .service import Orchestrator

log = logging.getLogger(__name__)


def build_scheduler(orch: Orchestrator) -> AsyncIOScheduler:
    scheduler = AsyncIOScheduler(timezone=orch.s.timezone)
    hour, minute = (int(x) for x in orch.s.brief_time.split(":"))
    scheduler.add_job(
        orch.send_brief,
        CronTrigger(hour=hour, minute=minute, timezone=orch.s.timezone),
        id="brief",
        max_instances=1,
        coalesce=True,
        misfire_grace_time=60 * 60,
    )
    if not orch.s.scheduler_enabled:
        return scheduler
    for spec in orch.agents.values():
        for i, cron in enumerate(spec.schedule):
            scheduler.add_job(
                orch.run_scheduled,
                CronTrigger.from_crontab(cron, timezone=orch.s.timezone),
                args=[spec.slug],
                id=f"{spec.slug}-{i}",
                max_instances=1,
                coalesce=True,
                misfire_grace_time=30 * 60,
            )
    return scheduler
