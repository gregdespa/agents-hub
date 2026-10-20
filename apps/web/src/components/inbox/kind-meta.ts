import {
  BriefcaseIcon,
  CalendarClockIcon,
  FileQuestionIcon,
  MailIcon,
  MegaphoneIcon,
  type LucideIcon,
} from "lucide-react";
import type { ApprovalKind, ApprovalStatus, Json } from "@hapaxio/shared/database";
import { asRecord, payloadText } from "@/lib/approvals";

export const KIND_ICONS: Record<ApprovalKind, LucideIcon> = {
  email_draft: MailIcon,
  post: MegaphoneIcon,
  application: BriefcaseIcon,
  calendar_block: CalendarClockIcon,
  other: FileQuestionIcon,
};

export const STATUS_BADGE: Record<ApprovalStatus, "outline" | "secondary" | "default" | "destructive"> = {
  pending: "outline",
  approved: "default",
  edited: "secondary",
  rejected: "destructive",
};

// Champs texte modifiables, par type de validation (formats : supabase/migrations, table approvals).
export type PayloadField = {
  key: string;
  label: string;
  multiline?: boolean;
  // Rendu Markdown dans l'aperçu.
  markdown?: boolean;
  // Liste stockée en tableau JSON : une ligne par élément dans l'éditeur.
  list?: boolean;
};

export const KIND_FIELDS: Record<ApprovalKind, PayloadField[]> = {
  email_draft: [
    { key: "to", label: "Destinataire" },
    { key: "subject", label: "Objet" },
    { key: "body", label: "Message", multiline: true, markdown: true },
  ],
  post: [
    { key: "platform", label: "Plateforme" },
    { key: "text", label: "Texte", multiline: true, markdown: true },
  ],
  application: [
    { key: "cover_letter", label: "Lettre de motivation", multiline: true, markdown: true },
    { key: "cv_highlights", label: "Points du CV à mettre en avant", multiline: true, list: true },
    { key: "outreach_message", label: "Message au fondateur ou au recruteur", multiline: true, markdown: true },
  ],
  calendar_block: [
    { key: "title", label: "Titre" },
    { key: "start", label: "Début" },
    { key: "end", label: "Fin" },
  ],
  other: [],
};

// Texte principal, celui que « Copier » met dans le presse-papiers.
export const MAIN_FIELD: Record<ApprovalKind, string | null> = {
  email_draft: "body",
  post: "text",
  application: "cover_letter",
  calendar_block: null,
  other: null,
};

export type Draft = Record<string, string>;

export function draftFromPayload(kind: ApprovalKind, payload: Json): Draft {
  if (kind === "other") return { json: JSON.stringify(payload ?? {}, null, 2) };
  const draft: Draft = {};
  for (const f of KIND_FIELDS[kind]) draft[f.key] = payloadText(payload, f.key);
  return draft;
}

// Reconstruit le payload à partir du brouillon, en gardant les clés inconnues de l'agent.
export function payloadFromDraft(
  kind: ApprovalKind,
  original: Json,
  draft: Draft,
): { ok: true; payload: { [key: string]: Json } } | { ok: false; error: string } {
  if (kind === "other") {
    try {
      const parsed: unknown = JSON.parse(draft.json ?? "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "Le contenu doit être un objet JSON." };
      }
      return { ok: true, payload: parsed as { [key: string]: Json } };
    } catch {
      return { ok: false, error: "JSON invalide." };
    }
  }
  const base = asRecord(original);
  const payload: { [key: string]: Json } = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined) payload[k] = v;
  for (const f of KIND_FIELDS[kind]) {
    const value = draft[f.key] ?? "";
    if (f.list && Array.isArray(base[f.key])) {
      payload[f.key] = value
        .split("\n")
        .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
        .filter(Boolean);
    } else if (value !== payloadText(original, f.key)) {
      payload[f.key] = value;
    }
  }
  return { ok: true, payload };
}

// Les retours à la ligne simples comptent dans un mail ou un post : on les garde au rendu Markdown.
export function keepLineBreaks(text: string): string {
  return text.replace(/([^\n])\n(?!\n)/g, "$1  \n");
}

export function mailtoHref(draft: Draft): string {
  const to = (draft.to ?? "")
    .split(/[,;]/)
    .map((a) => encodeURIComponent(a.trim()).replace(/%40/g, "@"))
    .filter(Boolean)
    .join(",");
  const params = new URLSearchParams();
  if (draft.subject) params.set("subject", draft.subject);
  if (draft.body) params.set("body", draft.body);
  // URLSearchParams encode les espaces en « + », que les clients mail n'interprètent pas.
  const query = params.toString().replace(/\+/g, "%20");
  return `mailto:${to}${query ? `?${query}` : ""}`;
}
