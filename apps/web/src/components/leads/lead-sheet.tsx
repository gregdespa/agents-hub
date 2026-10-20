"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { ExternalLinkIcon, MailIcon, Trash2Icon } from "lucide-react";
import { LEAD_PROJECT_LABELS, LEAD_STATUSES, LEAD_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { LeadStatus } from "@hapaxio/shared/database";
import { deleteLead, updateLeadDetails } from "@/app/(app)/leads/actions";
import { LinkedApprovals, type LinkedApproval } from "@/components/inbox/linked-approvals";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { FitScoreBadge } from "./fit-score-badge";
import { isOverdue, type BoardLead } from "./lead-card";

type Props = {
  lead: BoardLead | null;
  approvals: LinkedApproval[];
  onClose: () => void;
  onMove: (id: string, status: LeadStatus) => void;
};

export function LeadSheet({ lead, approvals, onClose, onMove }: Props) {
  return (
    <Sheet open={!!lead} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        {lead && (
          // Clé : le formulaire repart des valeurs de la base quand on change de fiche.
          <LeadDetails key={`${lead.id}:${lead.notes ?? ""}:${lead.next_action_at ?? ""}`} lead={lead} approvals={approvals} onClose={onClose} onMove={onMove} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function toDateInput(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(iso));
}

function LeadDetails({ lead, approvals, onClose, onMove }: Props & { lead: BoardLead }) {
  const [notes, setNotes] = useState(lead.notes ?? "");
  const [nextDate, setNextDate] = useState(toDateInput(lead.next_action_at));
  const [busy, startTransition] = useTransition();
  const dirty = notes !== (lead.notes ?? "") || nextDate !== toDateInput(lead.next_action_at);

  function save() {
    startTransition(async () => {
      const res = await updateLeadDetails(lead.id, { notes, next_action_date: nextDate });
      if (res.ok) toast.success("Fiche enregistrée");
      else toast.error(res.error);
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await deleteLead(lead.id);
      if (res.ok) {
        toast.success(`${lead.company} supprimé`);
        onClose();
      } else toast.error(res.error);
    });
  }

  let sourceHost: string | null = null;
  if (lead.source_url) {
    try {
      sourceHost = new URL(lead.source_url).hostname.replace(/^www\./, "");
    } catch {
      sourceHost = lead.source_url;
    }
  }

  return (
    <>
      <SheetHeader className="gap-2 border-b pr-12">
        <SheetTitle className="text-lg break-words">{lead.company}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{LEAD_PROJECT_LABELS[lead.project]}</Badge>
          <span>Ajouté le {formatDate(lead.created_at)}</span>
        </SheetDescription>
        <div className="flex items-center gap-2 pt-1">
          <Label htmlFor="lead-status" className="text-muted-foreground">
            Statut
          </Label>
          <Select value={lead.status} onValueChange={(v) => onMove(lead.id, v as LeadStatus)}>
            <SelectTrigger id="lead-status" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {LEAD_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {LEAD_STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">depuis le {formatDate(lead.status_changed_at)}</span>
        </div>
      </SheetHeader>

      <div className="space-y-6 p-4">
        <dl className="divide-y">
          <Row label="Contact">{lead.contact_name ?? <span className="text-muted-foreground">Non renseigné</span>}</Row>
          {lead.contact_email && (
            <Row label="E-mail">
              <a href={`mailto:${lead.contact_email}`} className="inline-flex items-center gap-1 underline-offset-2 hover:underline">
                <MailIcon className="size-3.5 shrink-0" />
                <span className="break-all">{lead.contact_email}</span>
              </a>
            </Row>
          )}
          {lead.role && <Row label="Rôle">{lead.role}</Row>}
          {lead.city && <Row label="Ville">{lead.city}</Row>}
          <Row label="Score">
            <FitScoreBadge score={lead.fit_score} />
          </Row>
          {lead.fit_reason && <Row label="Pourquoi">{lead.fit_reason}</Row>}
          <Row label="Source">
            {lead.source_url ? (
              <a
                href={lead.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-1 underline-offset-2 hover:underline"
              >
                <span className="truncate">{sourceHost}</span>
                <ExternalLinkIcon className="size-3.5 shrink-0" />
              </a>
            ) : (
              <span className="text-muted-foreground">Non renseignée</span>
            )}
          </Row>
        </dl>

        <section className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="lead-next">Prochaine action</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="lead-next"
                type="date"
                value={nextDate}
                onChange={(e) => setNextDate(e.target.value)}
                className="w-fit"
              />
              {isOverdue(lead.next_action_at) && <Badge variant="destructive">En retard</Badge>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-notes">Notes</Label>
            <Textarea
              id="lead-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Échanges, contexte, objections…"
              className="min-h-28"
              maxLength={5000}
            />
          </div>
          <Button size="sm" onClick={save} disabled={!dirty || busy}>
            Enregistrer
          </Button>
        </section>

        <Separator />

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Brouillons liés</h3>
          <LinkedApprovals approvals={approvals} />
        </section>

        <Separator />

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" size="sm" disabled={busy}>
              <Trash2Icon />
              Supprimer le lead
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer {lead.company} ?</AlertDialogTitle>
              <AlertDialogDescription>
                La fiche est effacée définitivement. Les brouillons liés restent dans les validations.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={remove}>
                Supprimer
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </>
  );
}
