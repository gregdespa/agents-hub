"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellIcon, CheckCheckIcon, ExternalLinkIcon } from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { NotificationLevel, NotificationRow } from "@hapaxio/shared/database";
import { NOTIFICATION_LEVEL_LABELS } from "@hapaxio/shared/constants";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { openExternal, safeLink } from "@/components/agents/links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type Client = ReturnType<typeof createClient>;

const LEVEL_BADGE: Record<NotificationLevel, { variant: "destructive" | "outline" | "secondary"; className?: string }> = {
  urgent: { variant: "destructive" },
  important: { variant: "outline", className: "border-amber-500/40 text-amber-400" },
  info: { variant: "secondary" },
};

// Cloche de l'en-tête : 20 dernières notifications, compteur des non lues, Realtime, toast pour les urgences.
export function NotificationsBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unread, setUnread] = useState(0);
  const clientRef = useRef<Client | null>(null);
  const loadRef = useRef<() => Promise<void>>(async () => {});

  const follow = useCallback(
    (link: string | null) => {
      const target = safeLink(link);
      if (!target) return;
      if (target.external) openExternal(target.href);
      else router.push(target.href);
    },
    [router],
  );

  const markRead = useCallback(async (ids: string[] | "all") => {
    const supabase = clientRef.current;
    if (!supabase) return;
    const readAt = new Date().toISOString();
    setItems((prev) => prev.map((n) => (!n.read_at && (ids === "all" || ids.includes(n.id)) ? { ...n, read_at: readAt } : n)));
    setUnread((prev) => (ids === "all" ? 0 : Math.max(0, prev - ids.length)));
    let query = supabase.from("notifications").update({ read_at: readAt }).is("read_at", null);
    if (ids !== "all") query = query.in("id", ids);
    const { error } = await query;
    if (error) {
      toast.error("Impossible de marquer comme lu", { description: error.message });
      void loadRef.current();
    }
  }, []);

  useEffect(() => {
    const supabase = createClient();
    clientRef.current = supabase;
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      const [list, count] = await Promise.all([
        supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(20),
        supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
      ]);
      if (cancelled) return;
      if (!list.error) setItems(list.data ?? []);
      if (!count.error) setUnread(count.count ?? 0);
    }
    loadRef.current = load;

    function urgentToast(row: NotificationRow) {
      const hasLink = safeLink(row.link) !== null;
      toast.error(row.title, {
        id: `urgent-${row.id}`,
        description: row.body ?? undefined,
        duration: Infinity,
        closeButton: true,
        action: {
          label: hasLink ? "Ouvrir" : "Marquer lu",
          onClick: () => {
            void markRead([row.id]);
            if (hasLink) follow(row.link);
          },
        },
      });
    }

    function start() {
      if (cancelled || channel) return;
      void load();
      channel = supabase
        .channel("bell:notifications")
        .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as NotificationRow;
            if (row.level === "urgent" && !row.read_at) urgentToast(row);
          }
          clearTimeout(timer);
          timer = setTimeout(() => void load(), 250);
        })
        .subscribe();
    }

    function stop() {
      if (channel) void supabase.removeChannel(channel);
      channel = null;
      setItems([]);
      setUnread(0);
    }

    // Pas de session (page de connexion, session expirée) : on ne charge rien.
    // Les appels Supabase sont différés hors du callback d'authentification (verrou interne).
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (session) start();
        else if (event === "SIGNED_OUT") stop();
      }, 0);
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      sub.subscription.unsubscribe();
      if (channel) void supabase.removeChannel(channel);
      channel = null;
    };
  }, [follow, markRead]);

  function onItemClick(n: NotificationRow) {
    if (!n.read_at) void markRead([n.id]);
    if (safeLink(n.link)) {
      setOpen(false);
      follow(n.link);
    }
  }

  const label = unread > 0 ? `Notifications, ${unread} non lue${unread > 1 ? "s" : ""}` : "Notifications";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} className="relative">
          <BellIcon className="size-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] gap-0 p-0">
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <p className="text-sm font-medium">Notifications</p>
          <Button variant="ghost" size="xs" disabled={unread === 0} onClick={() => void markRead("all")}>
            <CheckCheckIcon />
            Tout marquer lu
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">Aucune notification.</p>
        ) : (
          <ul className="max-h-[min(28rem,70dvh)] divide-y overflow-y-auto overscroll-contain">
            {items.map((n) => {
              const link = safeLink(n.link);
              const badge = LEVEL_BADGE[n.level];
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onItemClick(n)}
                    className={cn(
                      "flex w-full gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none",
                      n.read_at && "opacity-60",
                    )}
                  >
                    <span
                      className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-primary")}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={badge.variant} className={badge.className}>
                          {NOTIFICATION_LEVEL_LABELS[n.level]}
                        </Badge>
                        <span className="text-xs text-muted-foreground" title={formatDateTime(n.created_at)}>
                          {formatRelative(n.created_at)}
                        </span>
                        {link && <ExternalLinkIcon className="size-3 text-muted-foreground" aria-label="Lien" />}
                      </span>
                      <span className={cn("block text-sm [overflow-wrap:anywhere]", !n.read_at && "font-medium")}>
                        {n.title}
                      </span>
                      {n.body && (
                        <span className="line-clamp-3 block text-xs whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">
                          {n.body}
                        </span>
                      )}
                      <span className="sr-only">{n.read_at ? "Lue" : "Non lue"}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
