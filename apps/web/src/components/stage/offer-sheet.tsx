"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { ExternalLinkIcon, SparklesIcon } from "lucide-react";
import { JOB_STATUSES, JOB_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { JobOfferRow, JobStatus } from "@hapaxio/shared/database";
import { prepareApplication, updateOfferNotes } from "@/app/(app)/stage/actions";
import { LinkedApprovals, type LinkedApproval } from "@/components/inbox/linked-approvals";
import { FitScoreBadge } from "@/components/leads/fit-score-badge";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { FlagList, normalizeFlags } from "./flags";

type Props = {
  offer: JobOfferRow | null;
  approvals: LinkedApproval[];
  onClose: () => void;
  onStatus: (id: string, status: JobStatus) => void;
};

export function OfferSheet({ offer, approvals, onClose, onStatus }: Props) {
  return (
    <Sheet open={!!offer} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        {offer && (
          <OfferDetails
            key={`${offer.id}:${offer.notes ?? ""}`}
            offer={offer}
            approvals={approvals}
            onClose={onClose}
            onStatus={onStatus}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}

function OfferDetails({ offer, approvals, onStatus }: Props & { offer: JobOfferRow }) {
  const [notes, setNotes] = useState(offer.notes ?? "");
  const [busy, startTransition] = useTransition();
  const flags = normalizeFlags(offer.requirements_flags);
  const place = [offer.location, offer.country].filter(Boolean).join(", ");
  const hasPendingApplication = approvals.some((a) => a.kind === "application" && a.status === "pending");

  function saveNotes() {
    startTransition(async () => {
      const res = await updateOfferNotes(offer.id, notes);
      if (res.ok) toast.success("Notes enregistrées");
      else toast.error(res.error);
    });
  }

  function prepare() {
    startTransition(async () => {
      const res = await prepareApplication(offer.id);
      if (!res.ok) toast.error(res.error);
      else if (res.level === "success") toast.success(res.message);
      else toast.info(res.message);
    });
  }

  return (
    <>
      <SheetHeader className="gap-2 border-b pr-12">
        <SheetTitle className="text-lg leading-snug break-words">{offer.title}</SheetTitle>
        <SheetDescription className="break-words">
          {offer.company}
          {place && ` · ${place}`}
          {offer.posted_at && ` · publiée le ${formatDate(offer.posted_at)}`}
        </SheetDescription>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <FitScoreBadge score={offer.fit_score} />
          <Label htmlFor="offer-status" className="sr-only">
            Statut
          </Label>
          <Select value={offer.status} onValueChange={(v) => onStatus(offer.id, v as JobStatus)}>
            <SelectTrigger id="offer-status" size="sm">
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
          <Button variant="ghost" size="sm" asChild>
            <a href={offer.url} target="_blank" rel="noopener noreferrer">
              Voir l&apos;offre
              <ExternalLinkIcon />
            </a>
          </Button>
        </div>
      </SheetHeader>

      <div className="space-y-6 p-4">
        <div className="space-y-2">
          <Button onClick={prepare} disabled={busy} className="w-full sm:w-auto">
            <SparklesIcon />
            Préparer la candidature
          </Button>
          <p className="text-xs text-muted-foreground">
            {hasPendingApplication
              ? "Un brouillon de candidature attend déjà ta validation (plus bas)."
              : "L'agent Stage rédige lettre, points du CV et message, à valider dans l'inbox. Rien n'est envoyé."}
          </p>
        </div>

        <Section title="Pourquoi cette offre">
          {offer.fit_reason ? (
            <Markdown>{offer.fit_reason}</Markdown>
          ) : (
            <p className="text-sm text-muted-foreground">Pas d&apos;explication fournie.</p>
          )}
        </Section>

        <Section title="Exigences signalées">
          <FlagList flags={flags} />
        </Section>

        <Section title="Notes">
          <Textarea
            aria-label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Contact, échéance, impressions…"
            className="min-h-28"
            maxLength={5000}
          />
          <Button size="sm" onClick={saveNotes} disabled={busy || notes === (offer.notes ?? "")}>
            Enregistrer
          </Button>
        </Section>

        <Separator />

        <Section title="Brouillons liés">
          <LinkedApprovals approvals={approvals} />
        </Section>

        <p className="text-xs text-muted-foreground">Ajoutée le {formatDate(offer.created_at)}</p>
      </div>
    </>
  );
}
