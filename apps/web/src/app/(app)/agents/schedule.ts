import "server-only";
import { CronExpressionParser } from "cron-parser";
import { TIMEZONE } from "@hapaxio/shared/constants";

// Prochain déclenchement parmi les crons d'un agent (fuseau Europe/Paris).
// Les crons illisibles sont ignorés et signalés.
export function nextRun(crons: string[], now: Date): { next: Date | null; invalid: string[] } {
  let next: Date | null = null;
  const invalid: string[] = [];
  for (const expr of crons) {
    try {
      const date = CronExpressionParser.parse(expr, { currentDate: now, tz: TIMEZONE }).next().toDate();
      if (!next || date < next) next = date;
    } catch {
      invalid.push(expr);
    }
  }
  return { next, invalid };
}

// Une paire ROUTINE_URL_<SLUG> / ROUTINE_TOKEN_<SLUG> est-elle présente ? Ne renvoie qu'un booléen.
export function routineConfigured(slug: string): boolean {
  if (!/^[a-z][a-z0-9_]*$/.test(slug)) return false;
  const key = slug.toUpperCase();
  return Boolean(process.env[`ROUTINE_URL_${key}`] && process.env[`ROUTINE_TOKEN_${key}`]);
}
