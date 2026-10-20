// Résultat des actions serveur de /health et /library (partagé par les deux pages, importable côté serveur).
export type FireSummary = { status: "sent" | "pending" | "coalesced" | "failed" | "refused"; reason?: string };
export type ActionResult = { ok: true; fire?: FireSummary } | { ok: false; error: string };

export function toFireSummary(outcome: { status: FireSummary["status"]; reason?: string }): FireSummary {
  return outcome.reason ? { status: outcome.status, reason: outcome.reason } : { status: outcome.status };
}
