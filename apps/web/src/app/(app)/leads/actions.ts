"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LEAD_STATUSES } from "@hapaxio/shared/constants";
import { getSessionOrThrow } from "@/lib/auth";
import { requestFire } from "@/lib/fire";
import { parisDayRange } from "@/lib/format";
import { fireResult, type FireActionResult } from "./fire-message";

export type ActionResult = { ok: true } | { ok: false; error: string };

const id = z.uuid();
const status = z.enum(LEAD_STATUSES);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

export async function updateLeadStatus(leadId: string, next: string): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = z.object({ leadId: id, next: status }).safeParse({ leadId, next });
  if (!parsed.success) return { ok: false, error: "Statut invalide." };

  const { error } = await supabase.from("leads").update({ status: parsed.data.next }).eq("id", parsed.data.leadId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/leads");
  return { ok: true };
}

const detailsSchema = z.object({
  notes: optionalText(5000),
  // AAAA-MM-JJ (champ date) ou vide.
  next_action_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(""))
    .nullable()
    .optional(),
});

export async function updateLeadDetails(
  leadId: string,
  input: z.input<typeof detailsSchema>,
): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsedId = id.safeParse(leadId);
  const parsed = detailsSchema.safeParse(input);
  if (!parsedId.success || !parsed.success) return { ok: false, error: "Données invalides." };

  const update: { notes?: string | null; next_action_at?: string | null } = {};
  if (parsed.data.notes !== undefined) update.notes = parsed.data.notes;
  if (parsed.data.next_action_date !== undefined) {
    // Prochaine action le jour choisi à 09:00, heure de Paris.
    const day = parsed.data.next_action_date;
    update.next_action_at = day ? new Date(Date.parse(parisDayRange(day).start) + 9 * 3600_000).toISOString() : null;
  }
  const { error } = await supabase.from("leads").update(update).eq("id", parsedId.data);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/leads");
  return { ok: true };
}

const createSchema = z.object({
  project: z.enum(["shakeup", "hapaxio"]),
  company: z.string().trim().min(1, "Entreprise requise").max(200),
  contact_name: optionalText(200),
  contact_email: z
    .union([z.literal(""), z.email("Adresse e-mail invalide")])
    .transform((v) => v || null)
    .nullable()
    .optional(),
  role: optionalText(200),
  city: optionalText(200),
  source_url: z
    .union([z.literal(""), z.url("Lien invalide")])
    .transform((v) => v || null)
    .nullable()
    .optional(),
  fit_score: z.number().int().min(0).max(100).nullable().optional(),
  notes: optionalText(5000),
});

export async function createLead(input: z.input<typeof createSchema>): Promise<ActionResult & { id?: string }> {
  const { supabase } = await getSessionOrThrow();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides." };

  const { data, error } = await supabase.from("leads").insert(parsed.data).select("id").single();
  if (error) return { ok: false, error: error.message };
  revalidatePath("/leads");
  return { ok: true, id: data.id };
}

export async function deleteLead(leadId: string): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = id.safeParse(leadId);
  if (!parsed.success) return { ok: false, error: "Identifiant invalide." };

  const { error } = await supabase.from("leads").delete().eq("id", parsed.data);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/leads");
  return { ok: true };
}

export async function searchLeads(text: string): Promise<FireActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = z.string().trim().min(3, "Décris ta recherche en quelques mots.").max(1000).safeParse(text);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Demande invalide." };

  const outcome = await requestFire(supabase, "leads", parsed.data);
  revalidatePath("/leads");
  return fireResult(outcome, "Leads");
}
