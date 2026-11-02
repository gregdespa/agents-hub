import { toast } from "sonner";
import type { FireActionResult } from "./fire-result";

// Affiche le résultat d'un déclenchement (sent, pending, coalesced, failed, refused).
export function showFireToast(result: FireActionResult, agentName: string) {
  if (!result.ok) {
    toast.error(result.error);
    return;
  }
  const { status, reason } = result.fire;

  switch (status) {
    case "sent":
      toast.success(`${agentName} : exécution lancée`, { description: "Résultat dans le journal d'ici une à deux minutes." });
      break;
    case "coalesced":
      toast.info(`${agentName} : demande regroupée`, { description: "Une demande récente est déjà en cours." });
      break;
    case "pending":
      toast.warning(`${agentName} : demande en attente`, {
        description: reason ?? "Elle sera relancée automatiquement.",
      });
      break;
    case "failed":
      toast.error(`${agentName} : échec du lancement`, { description: reason ?? undefined, duration: 10_000 });
      break;
    case "refused":
      toast.error(`${agentName} : demande refusée`, { description: reason ?? undefined });
      break;
  }
}
