import type { FireOutcome } from "@/lib/fire";

// Résultat sérialisable d'une action serveur qui déclenche un agent (requestFire).
export type FireSummary = {
  status: FireOutcome["status"];
  reason: string | null;
  sessionUrl: string | null;
};

export type FireActionResult = { ok: true; fire: FireSummary } | { ok: false; error: string };

export function summarizeFire(outcome: FireOutcome): FireSummary {
  return {
    status: outcome.status,
    reason: "reason" in outcome ? outcome.reason : null,
    sessionUrl: "request" in outcome ? outcome.request.session_url : null,
  };
}
