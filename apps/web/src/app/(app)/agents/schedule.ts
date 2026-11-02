import "server-only";
import { CronExpressionParser } from "cron-parser";
import { TIMEZONE } from "@hapaxio/shared/constants";
import { missingConfig } from "@/lib/fire";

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

// Ce qui manque au serveur pour exécuter les agents (clé API, accès base…), ou null.
export function agentsConfigProblem(): string | null {
  return missingConfig();
}
