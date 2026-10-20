"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { JOB_STATUSES } from "@hapaxio/shared/constants";
import { getSessionOrThrow } from "@/lib/auth";
import { requestFire } from "@/lib/fire";
import { fireResult, type FireActionResult } from "../leads/fire-message";

export type ActionResult = { ok: true } | { ok: false; error: string };

const id = z.uuid();

export async function updateOfferStatus(offerId: string, next: string): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = z.object({ offerId: id, next: z.enum(JOB_STATUSES) }).safeParse({ offerId, next });
  if (!parsed.success) return { ok: false, error: "Statut invalide." };

  const { error } = await supabase.from("job_offers").update({ status: parsed.data.next }).eq("id", parsed.data.offerId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/stage");
  return { ok: true };
}

export async function updateOfferNotes(offerId: string, notes: string): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = z.object({ offerId: id, notes: z.string().trim().max(5000) }).safeParse({ offerId, notes });
  if (!parsed.success) return { ok: false, error: "Notes invalides (5 000 caractères au plus)." };

  const { error } = await supabase
    .from("job_offers")
    .update({ notes: parsed.data.notes || null })
    .eq("id", parsed.data.offerId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/stage");
  return { ok: true };
}

// Demande à l'agent Stage de préparer la candidature (lettre, points du CV, message) : il crée une
// validation « application ». Rien n'est envoyé.
export async function prepareApplication(offerId: string): Promise<FireActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = id.safeParse(offerId);
  if (!parsed.success) return { ok: false, error: "Identifiant invalide." };

  const { data: offer, error } = await supabase
    .from("job_offers")
    .select("id, title, company, url, status")
    .eq("id", parsed.data)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!offer) return { ok: false, error: "Offre introuvable." };

  const outcome = await requestFire(
    supabase,
    "stage",
    `Prépare la candidature pour l'offre ${offer.id} : ${offer.title} chez ${offer.company} (${offer.url})`,
  );

  // La candidature est en préparation dès que la demande est partie ou en file.
  if (offer.status === "new" && (outcome.status === "sent" || outcome.status === "pending")) {
    await supabase.from("job_offers").update({ status: "applying" }).eq("id", offer.id);
  }
  revalidatePath("/stage");
  return fireResult(outcome, "Stage");
}
