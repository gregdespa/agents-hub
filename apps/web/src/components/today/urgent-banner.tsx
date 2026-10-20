"use client";

import { useOptimistic, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CheckIcon, ExternalLinkIcon, SirenIcon } from "lucide-react";
import { markNotificationRead } from "@/app/(app)/today/actions";
import { safeLink } from "@/components/agents/links";
import { Button } from "@/components/ui/button";

export type UrgentItem = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  agent: string | null;
  timeLabel: string;
};

// Bandeau des urgences non lues, en tête de /today.
export function UrgentBanner({ items }: { items: UrgentItem[] }) {
  const [, startTransition] = useTransition();
  const [visible, hide] = useOptimistic(items, (state, id: string) => state.filter((n) => n.id !== id));

  if (visible.length === 0) return null;

  function markRead(id: string) {
    startTransition(async () => {
      hide(id);
      const res = await markNotificationRead(id);
      if (!res.ok) toast.error(res.error);
    });
  }

  return (
    <section
      aria-label="Urgences"
      className="mb-6 space-y-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3"
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
        <SirenIcon className="size-4" />
        {visible.length === 1 ? "1 urgence" : `${visible.length} urgences`}
      </p>
      <ul className="divide-y divide-destructive/20">
        {visible.map((n) => {
          const link = safeLink(n.link);
          return (
            <li key={n.id} className="flex flex-col gap-2 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium [overflow-wrap:anywhere]">{n.title}</p>
                {n.body && (
                  <p className="text-sm whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">{n.body}</p>
                )}
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {n.agent && <span className="capitalize">{n.agent} · </span>}
                  {n.timeLabel}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                {link &&
                  (link.external ? (
                    <Button asChild size="sm" variant="outline">
                      <a href={link.href} target="_blank" rel="noopener noreferrer">
                        <ExternalLinkIcon />
                        Ouvrir
                      </a>
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="outline">
                      <Link href={link.href}>Ouvrir</Link>
                    </Button>
                  ))}
                <Button size="sm" variant="secondary" onClick={() => markRead(n.id)}>
                  <CheckIcon />
                  Marquer lu
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
