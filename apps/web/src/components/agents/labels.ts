import type { FireStatus, RunStatus } from "@hapaxio/shared/database";

// Absents de @hapaxio/shared/constants : à y déplacer (signalé dans le compte rendu).
export const RUN_STATUS_LABELS: Record<RunStatus, string> = { ok: "OK", error: "Erreur" };
export const FIRE_STATUS_LABELS: Record<FireStatus, string> = {
  pending: "En attente",
  sent: "En cours",
  done: "Terminée",
  failed: "Échec",
};

export function formatDuration(startIso: string, endIso: string | null): string | null {
  if (!endIso) return null;
  const seconds = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min${seconds % 60 ? ` ${seconds % 60} s` : ""}`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
