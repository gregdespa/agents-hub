import { CronExpressionParser } from "cron-parser";
import { TIMEZONE } from "@hapaxio/shared/constants";

// Horaires des agents (agents.schedule_cron, fuseau Europe/Paris), évalués par /api/cron/tick toutes les
// 5 minutes. Un créneau passé depuis moins de GRACE_MINUTES est dû ; l'index unique
// (agent_slug, scheduled_for) garantit qu'il ne part qu'une fois, même si le cron passe plusieurs fois.
export const SCHEDULE_GRACE_MINUTES = 30;

export type DueSlot = { slug: string; slot: Date; cron: string };

export function dueSlots(
  agents: { slug: string; enabled: boolean; schedule_cron: string[] }[],
  now: Date,
  graceMinutes = SCHEDULE_GRACE_MINUTES,
): DueSlot[] {
  const due: DueSlot[] = [];
  for (const agent of agents) {
    if (!agent.enabled) continue;
    for (const cron of agent.schedule_cron) {
      let slot: Date;
      try {
        slot = CronExpressionParser.parse(cron, { currentDate: now, tz: TIMEZONE }).prev().toDate();
      } catch {
        continue;
      }
      if (now.getTime() - slot.getTime() <= graceMinutes * 60_000) due.push({ slug: agent.slug, slot, cron });
    }
  }
  return due;
}
