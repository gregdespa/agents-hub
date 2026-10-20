import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApprovalKind, ApprovalRow, ApprovalStatus, Database, Json } from "@hapaxio/shared/database";

// Décision sur une validation (spec, « L'humain décide »). Partagée par l'action serveur de /inbox
// et la route POST /api/approvals/[id]. Rien ne part depuis l'app : approuver signifie
// « je l'ai fait, ou je vais le faire moi-même après copie ».
// Pas de "server-only" : le module ne contient aucun secret (le client est fourni par l'appelant)
// et les fonctions pures (lecture du payload, .ics) servent aussi côté navigateur.

type Client = SupabaseClient<Database>;

export const FOLLOW_UP_DAYS = 5;

export type Decision = "approved" | "rejected";

export type DecideInput = {
  decision: Decision;
  // Payload modifié par l'utilisateur ; ignoré s'il est identique à l'original.
  editedPayload?: Json;
  note?: string | null;
  // Pour les tests.
  now?: Date;
};

export type DecideResult =
  | { ok: true; approval: ApprovalRow; status: ApprovalStatus; warnings: string[] }
  | { ok: false; error: string; code: "not_found" | "already_decided" | "db" };

// ---------------------------------------------------------------------------
// Lecture défensive des payloads (écrits par les agents : ne jamais supposer leur forme)
// ---------------------------------------------------------------------------

export type PayloadRecord = { [key: string]: Json | undefined };

export function asRecord(payload: Json | undefined): PayloadRecord {
  return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
}

export function payloadText(payload: Json | undefined, key: string): string {
  const value = asRecord(payload)[key];
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join("\n");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

// Ordre stable des clés pour comparer deux payloads.
function canonical(value: Json | undefined): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

export function payloadsEqual(a: Json | undefined, b: Json | undefined): boolean {
  return canonical(a) === canonical(b);
}

// Lien vers la ligne concernée, dans le dashboard.
export function refHref(refTable: string | null, refId: string | null): string | null {
  if (!refTable) return null;
  switch (refTable) {
    case "leads":
      return refId ? `/leads?lead=${encodeURIComponent(refId)}` : "/leads";
    case "job_offers":
      return refId ? `/stage?offer=${encodeURIComponent(refId)}` : "/stage";
    case "social_posts":
      return "/social";
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Décision
// ---------------------------------------------------------------------------

export async function decideApproval(supabase: Client, id: string, input: DecideInput): Promise<DecideResult> {
  const now = input.now ?? new Date();

  const { data: current, error: readError } = await supabase.from("approvals").select("*").eq("id", id).maybeSingle();
  if (readError) return { ok: false, code: "db", error: readError.message };
  if (!current) return { ok: false, code: "not_found", error: "Validation introuvable." };
  if (current.status !== "pending") return { ok: false, code: "already_decided", error: "Cette validation a déjà été traitée." };

  const edited =
    input.decision === "approved" &&
    input.editedPayload !== undefined &&
    !payloadsEqual(input.editedPayload, current.payload);
  const status: ApprovalStatus = input.decision === "rejected" ? "rejected" : edited ? "edited" : "approved";
  const note = input.note?.trim() || null;

  const patch: Database["public"]["Tables"]["approvals"]["Update"] = {
    status,
    decided_at: now.toISOString(),
    decision_note: note,
  };
  if (edited) patch.payload = input.editedPayload as Json;

  // Condition sur le statut : deux décisions simultanées ne peuvent pas passer toutes les deux.
  const { data: approval, error: updateError } = await supabase
    .from("approvals")
    .update(patch)
    .eq("id", id)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  if (updateError) return { ok: false, code: "db", error: updateError.message };
  if (!approval) return { ok: false, code: "already_decided", error: "Cette validation a déjà été traitée." };

  const warnings = status === "rejected" ? [] : await applyEffects(supabase, approval, now);
  return { ok: true, approval, status, warnings };
}

// Effets d'une approbation sur la ligne liée. Une erreur ici n'annule pas la décision : elle est
// renvoyée en avertissement pour que l'utilisateur corrige à la main.
async function applyEffects(supabase: Client, approval: ApprovalRow, now: Date): Promise<string[]> {
  const { kind, ref_table: refTable, ref_id: refId } = approval;
  if (!refId) return [];

  if (kind === "email_draft" && refTable === "leads") return leadContacted(supabase, approval, refId, now);
  if (kind === "application" && refTable === "job_offers") return jobApplied(supabase, refId);
  if (kind === "post" && refTable === "social_posts") return postApproved(supabase, approval, refId);
  // calendar_block : l'utilisateur crée l'événement lui-même (fichier .ics proposé par l'interface).
  return [];
}

async function leadContacted(supabase: Client, approval: ApprovalRow, leadId: string, now: Date): Promise<string[]> {
  const { data: lead, error } = await supabase
    .from("leads")
    .select("id, project, status, company")
    .eq("id", leadId)
    .maybeSingle();
  if (error) return [`Lead non mis à jour : ${error.message}`];
  if (!lead) return ["Le lead lié n'existe plus."];

  const warnings: string[] = [];
  const followUp = new Date(now.getTime() + FOLLOW_UP_DAYS * 86_400_000).toISOString();

  const { error: leadError } = await supabase
    .from("leads")
    .update({ next_action_at: followUp, ...(lead.status === "new" ? { status: "contacted" as const } : {}) })
    .eq("id", leadId);
  if (leadError) warnings.push(`Lead non mis à jour : ${leadError.message}`);

  // L'agent leads crée déjà une tâche de relance marquée [lead:<id>] : on la recale à J+5 au lieu d'en créer une autre.
  const tag = `[lead:${leadId}]`;
  const { data: existing } = await supabase
    .from("tasks")
    .select("id")
    .neq("status", "done")
    .ilike("notes", `%${tag}%`)
    .limit(1)
    .maybeSingle();
  const subject = payloadText(approval.payload, "subject");
  const { error: taskError } = existing
    ? await supabase.from("tasks").update({ due_at: followUp }).eq("id", existing.id)
    : await supabase.from("tasks").insert({
        title: `Relancer ${lead.company}`,
        notes: `${subject ? `Relance du mail « ${subject} ».` : `Relance après « ${approval.title} ».`} ${tag}`,
        due_at: followUp,
        project: lead.project,
        source: "inbox",
      });
  if (taskError) warnings.push(`Tâche de relance non enregistrée : ${taskError.message}`);

  return warnings;
}

async function jobApplied(supabase: Client, offerId: string): Promise<string[]> {
  const { data: offer, error } = await supabase.from("job_offers").select("id, status").eq("id", offerId).maybeSingle();
  if (error) return [`Offre non mise à jour : ${error.message}`];
  if (!offer) return ["L'offre liée n'existe plus."];
  // Ne pas faire reculer une offre déjà plus avancée (entretien, offre, refus).
  if (offer.status !== "new" && offer.status !== "applying") return [];

  const { error: updateError } = await supabase.from("job_offers").update({ status: "applied" }).eq("id", offerId);
  return updateError ? [`Offre non mise à jour : ${updateError.message}`] : [];
}

async function postApproved(supabase: Client, approval: ApprovalRow, postId: string): Promise<string[]> {
  const { data: post, error } = await supabase
    .from("social_posts")
    .select("id, status, draft_md")
    .eq("id", postId)
    .maybeSingle();
  if (error) return [`Post non mis à jour : ${error.message}`];
  if (!post) return ["Le post lié n'existe plus."];
  if (post.status === "published") return [];

  const text = payloadText(approval.payload, "text");
  const update: Database["public"]["Tables"]["social_posts"]["Update"] = { status: "approved" };
  if (approval.status === "edited" && text && text !== post.draft_md) update.draft_md = text;

  const { error: updateError } = await supabase.from("social_posts").update(update).eq("id", postId);
  return updateError ? [`Post non mis à jour : ${updateError.message}`] : [];
}

// ---------------------------------------------------------------------------
// Créneau : fichier .ics (RFC 5545) à importer dans l'agenda
// ---------------------------------------------------------------------------

const HHMM = /^(\d{1,2}):(\d{2})$/;

function icsEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsUtc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// Heure seule (« 09:30 ») : heure locale de Paris le jour `fallbackDate` (AAAA-MM-JJ).
function icsDateProp(name: string, value: string, fallbackDate: string): string | null {
  const m = value.trim().match(HHMM);
  if (m) {
    const hh = m[1].padStart(2, "0");
    if (Number(hh) > 23 || Number(m[2]) > 59) return null;
    return `${name};TZID=Europe/Paris:${fallbackDate.replace(/-/g, "")}T${hh}${m[2]}00`;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${name}:${icsUtc(d)}`;
}

export type CalendarBlock = { start: string; end: string; title: string };

export function readCalendarBlock(payload: Json | undefined, fallbackTitle = ""): CalendarBlock {
  return {
    start: payloadText(payload, "start"),
    end: payloadText(payload, "end"),
    title: payloadText(payload, "title") || fallbackTitle,
  };
}

export function buildIcs(
  block: CalendarBlock,
  opts: { uid: string; fallbackDate: string; now?: Date; description?: string },
): string | null {
  const start = icsDateProp("DTSTART", block.start, opts.fallbackDate);
  const end = icsDateProp("DTEND", block.end, opts.fallbackDate);
  if (!start || !end) return null;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//hapaxio//inbox//FR",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${opts.uid}@hapaxio`,
    `DTSTAMP:${icsUtc(opts.now ?? new Date())}`,
    start,
    end,
    `SUMMARY:${icsEscape(block.title || "Créneau")}`,
    ...(opts.description ? [`DESCRIPTION:${icsEscape(opts.description)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.join("\r\n")}\r\n`;
}

export function isApprovalKind(value: string): value is ApprovalKind {
  return ["email_draft", "post", "application", "calendar_block", "other"].includes(value);
}
