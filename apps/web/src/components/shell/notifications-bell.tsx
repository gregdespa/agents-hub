"use client";

// Ébauche : remplacée par l'agent « today/agents » (liste des notifications, Realtime, toasts urgents).
import { BellIcon } from "lucide-react";

export function NotificationsBell() {
  return <BellIcon className="size-5 text-muted-foreground" aria-label="Notifications" />;
}
