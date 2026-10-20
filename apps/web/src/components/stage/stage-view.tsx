"use client";

import { startTransition, useMemo, useOptimistic, useState } from "react";
import { toast } from "sonner";
import { ArrowDownIcon, ArrowUpIcon, MapPinIcon } from "lucide-react";
import { JOB_STATUSES, JOB_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { JobOfferRow, JobStatus } from "@hapaxio/shared/database";
import { updateOfferStatus } from "@/app/(app)/stage/actions";
import { setUrlParam } from "@/components/inbox/client-utils";
import type { LinkedApproval } from "@/components/inbox/linked-approvals";
import { FitScoreBadge } from "@/components/leads/fit-score-badge";
import { EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FlagBadges, hasBlockingFlag, normalizeFlags } from "./flags";
import { OfferSheet } from "./offer-sheet";

type SortKey = "score" | "date";
type Sort = { key: SortKey; dir: "desc" | "asc" };
type StatusFilter = JobStatus | "all";

const MIN_SCORES = [0, 50, 70, 85] as const;

function offerDate(o: JobOfferRow): string {
  return o.posted_at ?? o.created_at.slice(0, 10);
}

type Props = {
  offers: JobOfferRow[];
  approvalsByOffer: Record<string, LinkedApproval[]>;
  initialOfferId: string | null;
};

export function StageView({ offers, approvalsByOffer, initialOfferId }: Props) {
  const [optimisticOffers, setStatusOptimistic] = useOptimistic(
    offers,
    (state, { id, status }: { id: string; status: JobStatus }) =>
      state.map((o) => (o.id === id ? { ...o, status } : o)),
  );
  const [selectedId, setSelectedId] = useState<string | null>(initialOfferId);
  const [sort, setSort] = useState<Sort>({ key: "score", dir: "desc" });
  const [minScore, setMinScore] = useState(0);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [hideBlocking, setHideBlocking] = useState(false);

  // Lien vers /stage?offer=… alors que la page est déjà montée (état conservé entre navigations).
  const [prevInitialId, setPrevInitialId] = useState(initialOfferId);
  if (initialOfferId !== prevInitialId) {
    setPrevInitialId(initialOfferId);
    if (initialOfferId) setSelectedId(initialOfferId);
  }

  const counts = useMemo(() => {
    const c = Object.fromEntries(JOB_STATUSES.map((s) => [s, 0])) as Record<JobStatus, number>;
    for (const o of optimisticOffers) c[o.status] += 1;
    return c;
  }, [optimisticOffers]);

  const visible = useMemo(() => {
    const list = optimisticOffers.filter(
      (o) =>
        (minScore === 0 || (o.fit_score ?? -1) >= minScore) &&
        (status === "all" || o.status === status) &&
        (!hideBlocking || !hasBlockingFlag(o.requirements_flags)),
    );
    const sign = sort.dir === "desc" ? -1 : 1;
    return list.sort((a, b) => {
      const primary =
        sort.key === "score"
          ? (a.fit_score ?? -1) - (b.fit_score ?? -1)
          : offerDate(a).localeCompare(offerDate(b));
      const secondary = sort.key === "score" ? offerDate(a).localeCompare(offerDate(b)) : (a.fit_score ?? -1) - (b.fit_score ?? -1);
      return sign * (primary || secondary);
    });
  }, [optimisticOffers, minScore, status, hideBlocking, sort]);

  const selected = optimisticOffers.find((o) => o.id === selectedId) ?? null;

  function open(id: string | null) {
    setSelectedId(id);
    setUrlParam("offer", id);
  }

  function changeStatus(id: string, next: JobStatus) {
    startTransition(async () => {
      setStatusOptimistic({ id, status: next });
      const res = await updateOfferStatus(id, next);
      if (!res.ok) toast.error(`Statut non modifié : ${res.error}`);
    });
  }

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  }

  const filtersActive = minScore > 0 || status !== "all" || hideBlocking;

  if (offers.length === 0) {
    return (
      <EmptyState>
        Aucune offre pour l&apos;instant. L&apos;agent Stage cherche chaque matin à 08:00 ; les offres retenues
        apparaîtront ici avec leur score et leurs exigences bloquantes.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-5">
      {/* Pipeline : un clic filtre sur le statut. */}
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6" role="group" aria-label="Pipeline de candidature">
        {JOB_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus((cur) => (cur === s ? "all" : s))}
            aria-pressed={status === s}
            className={cn(
              "min-w-0 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              status === s && "border-primary/60 bg-primary/5",
            )}
          >
            <span className="block text-xl font-semibold tabular-nums">{counts[s]}</span>
            <span className="block truncate text-xs text-muted-foreground">{JOB_STATUS_LABELS[s]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-2">
          <Label htmlFor="min-score" className="text-muted-foreground">
            Score
          </Label>
          <Select value={String(minScore)} onValueChange={(v) => setMinScore(Number(v))}>
            <SelectTrigger id="min-score" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {MIN_SCORES.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {m === 0 ? "Tous" : `≥ ${m}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="status-filter" className="text-muted-foreground">
            Statut
          </Label>
          <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
            <SelectTrigger id="status-filter" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="all">Tous</SelectItem>
              {JOB_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {JOB_STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="hide-blocking" checked={hideBlocking} onCheckedChange={setHideBlocking} />
          <Label htmlFor="hide-blocking">Masquer les offres bloquées</Label>
        </div>
        <div className="flex items-center gap-2 md:hidden">
          <Label htmlFor="sort" className="text-muted-foreground">
            Tri
          </Label>
          <Select value={sort.key} onValueChange={(v) => setSort({ key: v as SortKey, dir: "desc" })}>
            <SelectTrigger id="sort" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="score">Score</SelectItem>
              <SelectItem value="date">Date</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {filtersActive && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setMinScore(0);
              setStatus("all");
              setHideBlocking(false);
            }}
          >
            Réinitialiser
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {visible.length} / {offers.length} offre{offers.length > 1 ? "s" : ""}
        </span>
      </div>

      {visible.length === 0 ? (
        <EmptyState>Aucune offre ne correspond à ces filtres.</EmptyState>
      ) : (
        <>
          {/* Bureau : tableau */}
          <div className="hidden rounded-xl border md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">
                    <SortButton label="Score" active={sort.key === "score"} dir={sort.dir} onClick={() => toggleSort("score")} />
                  </TableHead>
                  <TableHead>Offre</TableHead>
                  <TableHead>Lieu</TableHead>
                  <TableHead className="w-24">
                    <SortButton label="Date" active={sort.key === "date"} dir={sort.dir} onClick={() => toggleSort("date")} />
                  </TableHead>
                  <TableHead>Exigences</TableHead>
                  <TableHead className="w-44">Statut</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((o) => (
                  <TableRow
                    key={o.id}
                    onClick={() => open(o.id)}
                    data-state={selectedId === o.id ? "selected" : undefined}
                    className="cursor-pointer"
                  >
                    <TableCell>
                      <FitScoreBadge score={o.fit_score} />
                    </TableCell>
                    <TableCell className="max-w-72 whitespace-normal">
                      <button
                        type="button"
                        className="text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                        onClick={(e) => {
                          e.stopPropagation();
                          open(o.id);
                        }}
                      >
                        {o.title}
                      </button>
                      <p className="text-xs text-muted-foreground">{o.company}</p>
                    </TableCell>
                    <TableCell className="max-w-40 truncate text-muted-foreground">
                      {[o.location, o.country].filter(Boolean).join(", ") || "–"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(offerDate(o))}</TableCell>
                    <TableCell className="max-w-64 whitespace-normal" onClick={(e) => e.stopPropagation()}>
                      <FlagBadges flags={normalizeFlags(o.requirements_flags)} />
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <StatusSelect value={o.status} onChange={(s) => changeStatus(o.id, s)} label={o.title} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Téléphone : cartes */}
          <ul className="space-y-2 md:hidden">
            {visible.map((o) => {
              const flags = normalizeFlags(o.requirements_flags);
              const place = [o.location, o.country].filter(Boolean).join(", ");
              return (
                <li key={o.id} className="space-y-2 rounded-lg border p-3">
                  <button type="button" onClick={() => open(o.id)} className="flex w-full min-w-0 items-start gap-2 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block leading-snug font-medium break-words">{o.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {o.company} · {formatDate(offerDate(o))}
                      </span>
                      {place && (
                        <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                          <MapPinIcon className="size-3 shrink-0" />
                          <span className="truncate">{place}</span>
                        </span>
                      )}
                    </span>
                    <FitScoreBadge score={o.fit_score} />
                  </button>
                  {flags.length > 0 && <FlagBadges flags={flags} />}
                  <StatusSelect value={o.status} onChange={(s) => changeStatus(o.id, s)} label={o.title} />
                </li>
              );
            })}
          </ul>
        </>
      )}

      <OfferSheet
        offer={selected}
        approvals={selected ? (approvalsByOffer[selected.id] ?? []) : []}
        onClose={() => open(null)}
        onStatus={changeStatus}
      />
    </div>
  );
}

function SortButton({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onClick: () => void;
}) {
  const Icon = dir === "desc" ? ArrowDownIcon : ArrowUpIcon;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("inline-flex items-center gap-1 hover:text-foreground", active && "text-foreground")}
      aria-label={`Trier par ${label.toLowerCase()}`}
      aria-pressed={active}
    >
      {label}
      {active && <Icon className="size-3.5" />}
    </button>
  );
}

function StatusSelect({ value, onChange, label }: { value: JobStatus; onChange: (s: JobStatus) => void; label: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as JobStatus)}>
      <SelectTrigger size="sm" className="w-full max-w-56" aria-label={`Statut de ${label}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {JOB_STATUSES.map((s) => (
          <SelectItem key={s} value={s}>
            {JOB_STATUS_LABELS[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
