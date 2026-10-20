import { toast } from "sonner";
import type { FireActionResult } from "./fire-result";
import { openExternal, safeLink } from "./links";

// Affiche le résultat d'un déclenchement (sent, pending, coalesced, failed, refused).
export function showFireToast(result: FireActionResult, agentName: string) {
  if (!result.ok) {
    toast.error(result.error);
    return;
  }
  const { status, reason, sessionUrl } = result.fire;
  const session = safeLink(sessionUrl);
  const action =
    session?.external === true
      ? { label: "Voir la session", onClick: () => openExternal(session.href) }
      : undefined;

  switch (status) {
    case "sent":
      toast.success(`${agentName} : demande envoyée`, {
        description: session ? undefined : "Session lancée.",
        action,
      });
      break;
    case "coalesced":
      toast.info(`${agentName} : demande regroupée`, {
        description: "Une demande récente est déjà en cours.",
        action,
      });
      break;
    case "pending":
      toast.warning(`${agentName} : demande en attente`, {
        description: reason ?? "Elle sera renvoyée automatiquement.",
      });
      break;
    case "failed":
      toast.error(`${agentName} : échec de l'envoi`, { description: reason ?? undefined, duration: 10_000 });
      break;
    case "refused":
      toast.error(`${agentName} : demande refusée`, { description: reason ?? undefined });
      break;
  }
}
