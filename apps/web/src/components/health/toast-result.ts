"use client";

import { toast } from "sonner";
import type { ActionResult, FireSummary } from "./action-result";

const FIRE_MESSAGES: Record<FireSummary["status"], string> = {
  sent: "Agent prévenu.",
  coalesced: "Regroupé avec la demande en cours.",
  pending: "Agent en file d'attente.",
  failed: "L'agent n'a pas pu être prévenu.",
  refused: "Agent non déclenché.",
};

// Toast unique : succès de l'enregistrement + état du déclenchement de l'agent.
export function toastResult(result: ActionResult, success: string): boolean {
  if (!result.ok) {
    toast.error(result.error);
    return false;
  }
  const fire = result.fire;
  if (!fire) {
    toast.success(success);
    return true;
  }
  const description = fire.reason ? `${FIRE_MESSAGES[fire.status]} ${fire.reason}` : FIRE_MESSAGES[fire.status];
  if (fire.status === "failed" || fire.status === "refused") toast.warning(success, { description });
  else toast.success(success, { description });
  return true;
}
