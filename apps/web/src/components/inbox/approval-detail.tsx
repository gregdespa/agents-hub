"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowUpRightIcon,
  CalendarPlusIcon,
  CheckIcon,
  CopyIcon,
  MailIcon,
  PencilIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { APPROVAL_KIND_LABELS, APPROVAL_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { ApprovalRow } from "@hapaxio/shared/database";
import { decideApprovalAction } from "@/app/(app)/inbox/actions";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { buildIcs, payloadsEqual, readCalendarBlock, refHref } from "@/lib/approvals";
import { formatDateTime, todayParis } from "@/lib/format";
import { copyText, downloadFile } from "./client-utils";
import {
  KIND_FIELDS,
  KIND_ICONS,
  MAIN_FIELD,
  STATUS_BADGE,
  draftFromPayload,
  keepLineBreaks,
  mailtoHref,
  payloadFromDraft,
  type Draft,
} from "./kind-meta";

export type InboxItem = ApprovalRow & { agentName: string; refLabel: string | null };

export function ApprovalDetail({ item, onDecided }: { item: InboxItem; onDecided?: () => void }) {
  const kind = item.kind;
  const pending = item.status === "pending";
  const [draft, setDraft] = useState<Draft>(() => draftFromPayload(kind, item.payload));
  const [editing, setEditing] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, startTransition] = useTransition();

  const built = payloadFromDraft(kind, item.payload, draft);
  const changed = built.ok && !payloadsEqual(built.payload, item.payload);
  const KindIcon = KIND_ICONS[kind];
  const href = refHref(item.ref_table, item.ref_id);
  const mainKey = MAIN_FIELD[kind];

  function decide(decision: "approved" | "rejected") {
    if (decision === "approved" && !built.ok) {
      toast.error(built.error);
      return;
    }
    startTransition(async () => {
      const res = await decideApprovalAction({
        id: item.id,
        decision,
        payload: decision === "approved" && changed && built.ok ? built.payload : undefined,
        note: decision === "rejected" ? note : undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRejectOpen(false);
      toast.success(decision === "rejected" ? "Rejeté" : changed ? "Version modifiée approuvée" : "Approuvé");
      for (const w of res.warnings) toast.warning(w);
      onDecided?.();
    });
  }

  function downloadIcs() {
    const ics = buildIcs(readCalendarBlock(draft, item.title), {
      uid: item.id,
      fallbackDate: todayParis(new Date(item.created_at)),
      description: `Proposé par ${item.agentName} (hapaxio)`,
    });
    if (!ics) {
      toast.error("Dates du créneau illisibles : modifie-les avant de télécharger.");
      return;
    }
    downloadFile(`creneau-${item.id.slice(0, 8)}.ics`, ics, "text/calendar;charset=utf-8");
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="space-y-2 pr-8 md:pr-0">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline">
            <KindIcon />
            {APPROVAL_KIND_LABELS[kind]}
          </Badge>
          {!pending && <Badge variant={STATUS_BADGE[item.status]}>{APPROVAL_STATUS_LABELS[item.status]}</Badge>}
          <span>{item.agentName}</span>
          <span aria-hidden>·</span>
          <time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time>
        </div>
        <h2 className="text-lg leading-snug font-semibold break-words">{item.title}</h2>
        {href && (
          <Link
            href={href}
            className="inline-flex max-w-full items-center gap-1 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            <span className="truncate">{item.refLabel ?? "Voir la fiche liée"}</span>
            <ArrowUpRightIcon className="size-3.5 shrink-0" />
          </Link>
        )}
        {!pending && (
          <p className="text-xs text-muted-foreground">
            Traité le {formatDateTime(item.decided_at)}
            {item.decision_note ? ` · « ${item.decision_note} »` : ""}
          </p>
        )}
      </div>

      {editing ? (
        <EditForm kind={kind} draft={draft} onChange={setDraft} />
      ) : (
        <Preview item={item} draft={draft} />
      )}

      <div className="flex flex-wrap gap-2 border-t pt-4">
        {pending && (
          <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)} disabled={busy}>
            {editing ? <Undo2Icon /> : <PencilIcon />}
            {editing ? "Aperçu" : "Modifier"}
          </Button>
        )}
        {mainKey && (
          <Button variant="outline" size="sm" onClick={() => copyText(draft[mainKey] ?? "")}>
            <CopyIcon />
            Copier
          </Button>
        )}
        {kind === "other" && (
          <Button variant="outline" size="sm" onClick={() => copyText(draft.json ?? "")}>
            <CopyIcon />
            Copier
          </Button>
        )}
        {kind === "email_draft" && (
          <Button variant="outline" size="sm" asChild>
            <a href={mailtoHref(draft)}>
              <MailIcon />
              Ouvrir dans le client mail
            </a>
          </Button>
        )}
        {kind === "calendar_block" && (
          <Button variant="outline" size="sm" onClick={downloadIcs}>
            <CalendarPlusIcon />
            Fichier .ics
          </Button>
        )}
        {editing && changed && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDraft(draftFromPayload(kind, item.payload))}
            disabled={busy}
          >
            Annuler les modifications
          </Button>
        )}
      </div>

      {pending && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => decide("approved")} disabled={busy} className="flex-1 sm:flex-none">
              <CheckIcon />
              {changed ? "Approuver la version modifiée" : "Approuver"}
            </Button>
            <Button
              variant="destructive"
              onClick={() => setRejectOpen(true)}
              disabled={busy}
              className="flex-1 sm:flex-none"
            >
              <XIcon />
              Rejeter
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Rien ne part depuis hapaxio : approuver indique que tu l&apos;as fait ou que tu t&apos;en charges.
          </p>
        </div>
      )}

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rejeter ce brouillon ?</DialogTitle>
            <DialogDescription>La ligne liée ne change pas. La note aide l&apos;agent à mieux viser.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={`note-${item.id}`}>Note (facultatif)</Label>
            <Textarea
              id={`note-${item.id}`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex. : hors cible, ton trop commercial…"
              maxLength={2000}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)} disabled={busy}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={() => decide("rejected")} disabled={busy}>
              Rejeter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      onClick={() => copyText(text, `${label} copié`)}
      aria-label={`Copier : ${label}`}
      disabled={!text}
    >
      <CopyIcon />
    </Button>
  );
}

function Field({ label, text, children }: { label: string; text: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</h3>
        <CopyButton text={text} label={label} />
      </div>
      {children}
    </section>
  );
}

function Empty() {
  return <p className="text-sm text-muted-foreground italic">Vide</p>;
}

function Preview({ item, draft }: { item: InboxItem; draft: Draft }) {
  const kind = item.kind;

  if (kind === "other") {
    return (
      <pre className="max-h-[60vh] overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap break-words">
        {draft.json}
      </pre>
    );
  }

  if (kind === "calendar_block") {
    const fmt = (v: string) => (/^\d{4}-\d{2}-\d{2}T/.test(v) ? formatDateTime(v) : v || "?");
    return (
      <div className="rounded-lg border p-3 text-sm">
        <p className="font-medium">{draft.title || item.title}</p>
        <p className="text-muted-foreground">
          {fmt(draft.start ?? "")} → {fmt(draft.end ?? "")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {KIND_FIELDS[kind].map((f) => {
        const text = draft[f.key] ?? "";
        if (!f.multiline) {
          return (
            <Field key={f.key} label={f.label} text={text}>
              {text ? <p className="text-sm break-words">{text}</p> : <Empty />}
            </Field>
          );
        }
        return (
          <Field key={f.key} label={f.label} text={text}>
            {!text ? (
              <Empty />
            ) : f.list ? (
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {text
                  .split("\n")
                  .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
                  .filter(Boolean)
                  .map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
              </ul>
            ) : (
              <div className="rounded-lg border bg-muted/20 p-3 break-words">
                <Markdown>{keepLineBreaks(text)}</Markdown>
              </div>
            )}
            {kind === "post" && f.key === "text" && (
              <p className="text-right text-xs text-muted-foreground">{text.length} caractères</p>
            )}
          </Field>
        );
      })}
    </div>
  );
}

function EditForm({ kind, draft, onChange }: { kind: InboxItem["kind"]; draft: Draft; onChange: (d: Draft) => void }) {
  const set = (key: string, value: string) => onChange({ ...draft, [key]: value });

  if (kind === "other") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor="payload-json">Contenu (JSON)</Label>
        <Textarea
          id="payload-json"
          value={draft.json ?? ""}
          onChange={(e) => set("json", e.target.value)}
          className="min-h-64 font-mono text-xs"
          spellCheck={false}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {KIND_FIELDS[kind].map((f) => (
        <div key={f.key} className="space-y-1.5">
          <Label htmlFor={`f-${f.key}`}>{f.label}</Label>
          {f.multiline ? (
            <Textarea
              id={`f-${f.key}`}
              value={draft[f.key] ?? ""}
              onChange={(e) => set(f.key, e.target.value)}
              className={f.list ? "min-h-28" : "min-h-48"}
            />
          ) : (
            <Input id={`f-${f.key}`} value={draft[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />
          )}
          {f.list && <p className="text-xs text-muted-foreground">Un point par ligne.</p>}
          {kind === "calendar_block" && f.key !== "title" && (
            <p className="text-xs text-muted-foreground">Format : 2026-10-21T09:00:00+02:00 ou 09:00.</p>
          )}
        </div>
      ))}
    </div>
  );
}
