"use client";

import { useMemo, useState } from "react";
import { InboxIcon } from "lucide-react";
import { APPROVAL_KIND_LABELS, APPROVAL_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { ApprovalKind } from "@hapaxio/shared/database";
import { EmptyState } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ApprovalDetail, type InboxItem } from "./approval-detail";
import { setUrlParam, useMediaQuery } from "./client-utils";
import { KIND_ICONS, STATUS_BADGE } from "./kind-meta";

type Tab = "pending" | "done";
type KindFilter = ApprovalKind | "all";

const KINDS = Object.keys(APPROVAL_KIND_LABELS) as ApprovalKind[];

export function InboxView({ items, initialId }: { items: InboxItem[]; initialId: string | null }) {
  const initial = items.find((i) => i.id === initialId);
  const [tab, setTab] = useState<Tab>(initial && initial.status !== "pending" ? "done" : "pending");
  const [kind, setKind] = useState<KindFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(initial?.id ?? null);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  // Lien vers /inbox?id=… alors que la page est déjà montée (état conservé entre navigations).
  const [prevInitialId, setPrevInitialId] = useState(initialId);
  if (initialId !== prevInitialId) {
    setPrevInitialId(initialId);
    if (initialId && initial) {
      setSelectedId(initialId);
      setTab(initial.status === "pending" ? "pending" : "done");
      setKind("all");
    }
  }

  const pendingCount = items.filter((i) => i.status === "pending").length;
  const visible = useMemo(
    () =>
      items.filter(
        (i) => (tab === "pending" ? i.status === "pending" : i.status !== "pending") && (kind === "all" || i.kind === kind),
      ),
    [items, tab, kind],
  );
  // Sur bureau, le premier élément est ouvert par défaut.
  const selected = visible.find((i) => i.id === selectedId) ?? (isDesktop ? visible[0] : undefined);

  function select(id: string | null) {
    setSelectedId(id);
    setUrlParam("id", id);
  }

  function afterDecision(decidedId: string) {
    const idx = visible.findIndex((i) => i.id === decidedId);
    const next = visible[idx + 1] ?? visible[idx - 1];
    select(isDesktop && next && next.id !== decidedId ? next.id : null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <TabsList>
            <TabsTrigger value="pending">
              En attente
              {pendingCount > 0 && <Badge className="h-4 px-1.5 text-[10px]">{pendingCount}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="done">Traitées</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select value={kind} onValueChange={(v) => setKind(v as KindFilter)}>
          <SelectTrigger size="sm" aria-label="Filtrer par type" className="ml-auto">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="all">Tous les types</SelectItem>
            {KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {APPROVAL_KIND_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {visible.length === 0 ? (
        <EmptyState>
          {tab === "pending"
            ? kind === "all"
              ? "Rien à valider. Les brouillons des agents (mails, posts, candidatures, créneaux) arriveront ici."
              : `Aucun élément de type « ${APPROVAL_KIND_LABELS[kind]} » en attente.`
            : "Aucune validation traitée pour l'instant."}
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <ul className="min-w-0 space-y-1.5" aria-label="Validations">
            {visible.map((item) => (
              <li key={item.id}>
                <ListRow item={item} active={selected?.id === item.id} onClick={() => select(item.id)} />
              </li>
            ))}
          </ul>

          {isDesktop && (
            <div className="min-w-0 self-start rounded-xl border p-5 md:sticky md:top-20 md:max-h-[calc(100dvh-6rem)] md:overflow-y-auto">
              {selected ? (
                <ApprovalDetail
                  key={`${selected.id}:${selected.status}`}
                  item={selected}
                  onDecided={() => afterDecision(selected.id)}
                />
              ) : (
                <div className="flex flex-col items-center gap-2 py-16 text-sm text-muted-foreground">
                  <InboxIcon className="size-6" />
                  Choisis un élément dans la liste.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!isDesktop && (
        <Sheet open={!!selected} onOpenChange={(open) => !open && select(null)}>
          <SheetContent
            side="bottom"
            className="max-h-[92dvh] overflow-y-auto rounded-t-xl px-4 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            <SheetTitle className="sr-only">{selected?.title ?? "Validation"}</SheetTitle>
            <SheetDescription className="sr-only">Aperçu et décision</SheetDescription>
            {selected && (
              <ApprovalDetail
                key={`${selected.id}:${selected.status}`}
                item={selected}
                onDecided={() => afterDecision(selected.id)}
              />
            )}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

function ListRow({ item, active, onClick }: { item: InboxItem; active: boolean; onClick: () => void }) {
  const Icon = KIND_ICONS[item.kind];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full min-w-0 items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        active && "border-primary/50 bg-muted/60",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label={APPROVAL_KIND_LABELS[item.kind]} />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="line-clamp-2 text-sm font-medium break-words">{item.title}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate">{item.agentName}</span>
          <span aria-hidden>·</span>
          <time dateTime={item.created_at} className="shrink-0" suppressHydrationWarning>
            {formatRelative(item.created_at)}
          </time>
        </span>
        {item.refLabel && <span className="block truncate text-xs text-muted-foreground">{item.refLabel}</span>}
      </span>
      {item.status !== "pending" && (
        <Badge variant={STATUS_BADGE[item.status]} className="shrink-0">
          {APPROVAL_STATUS_LABELS[item.status]}
        </Badge>
      )}
    </button>
  );
}
