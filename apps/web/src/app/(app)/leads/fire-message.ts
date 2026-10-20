import type { FireOutcome } from "@/lib/fire";

// Résultat d'un déclenchement d'agent, prêt à afficher en toast (utilisé par /leads et /stage).
export type FireActionResult =
  | { ok: true; level: "success" | "info"; message: string; sessionUrl?: string | null }
  | { ok: false; error: string };

export function fireResult(outcome: FireOutcome, agentLabel: string): FireActionResult {
  switch (outcome.status) {
    case "sent":
      return {
        ok: true,
        level: "success",
        message: `Demande envoyée à l'agent ${agentLabel}. Les résultats arriveront dans quelques minutes.`,
        sessionUrl: outcome.request.session_url,
      };
    case "pending":
      return { ok: true, level: "info", message: `Demande mise en file : ${outcome.reason}.` };
    case "coalesced":
      return { ok: true, level: "info", message: "Une demande toute récente est déjà en cours pour cet agent." };
    case "failed":
      return { ok: false, error: `Échec du déclenchement : ${outcome.reason}` };
    case "refused":
      return { ok: false, error: `Demande refusée : ${outcome.reason}` };
  }
}
