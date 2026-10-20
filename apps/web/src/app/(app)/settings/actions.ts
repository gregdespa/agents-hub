"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Json } from "@hapaxio/shared/database";
import { getSessionOrThrow } from "@/lib/auth";
import { destroyAsset, publicIdFromDeliveryUrl } from "@/lib/cloudinary";
import { firstIssue, goalInputSchema, isEditableSettingKey, validateSetting } from "@/lib/settings";

export type ActionResult = { ok: true } | { ok: false; error: string };

const uuid = z.uuid();

function fail(error: string): ActionResult {
  return { ok: false, error };
}

// Enregistre une clé de settings : update sur key, insert si la ligne n'existe pas encore.
// owner_id est rempli par la base (public.owner_id()).
export async function saveSetting(key: string, value: unknown): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!isEditableSettingKey(key)) return fail("Réglage non modifiable");
  const parsed = validateSetting(key, value);
  if (!parsed.ok) return fail(parsed.error);

  const json = parsed.value as Json;
  const { data, error } = await supabase.from("settings").update({ value: json }).eq("key", key).select("id");
  if (error) return fail(error.message);
  if (!data || data.length === 0) {
    const { error: insertError } = await supabase.from("settings").insert({ key, value: json });
    if (insertError) return fail(insertError.message);
  }
  revalidatePath("/settings");
  return { ok: true };
}

export async function createGoal(input: unknown): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = goalInputSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { domain, title, active, target } = parsed.data;
  const { error } = await supabase.from("goals").insert({ domain, title, active, target: target as Json });
  if (error) return fail(error.message);
  revalidatePath("/settings");
  return { ok: true };
}

export async function updateGoal(id: string, input: unknown): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success) return fail("Objectif introuvable");
  const parsed = goalInputSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { domain, title, active, target } = parsed.data;
  const { error } = await supabase
    .from("goals")
    .update({ domain, title, active, target: target as Json })
    .eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/settings");
  return { ok: true };
}

export async function setGoalActive(id: string, active: boolean): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success || typeof active !== "boolean") return fail("Requête invalide");
  const { error } = await supabase.from("goals").update({ active }).eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/settings");
  return { ok: true };
}

export async function deleteGoal(id: string): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success) return fail("Objectif introuvable");
  const { error } = await supabase.from("goals").delete().eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/settings");
  return { ok: true };
}

export type DeleteHealthResult =
  | { ok: true; deleted: { meals: number; workouts: number; body_metrics: number }; photos: number }
  | { ok: false; error: string };

// Suppression des données de santé (spec, Sécurité), photos Cloudinary comprises.
// `photos` = nombre de photos qui n'ont pas pu être supprimées de Cloudinary (à faire à la main).
export async function deleteHealthData(confirmation: string): Promise<DeleteHealthResult> {
  const { supabase } = await getSessionOrThrow();
  if (confirmation !== "SUPPRIMER") return { ok: false, error: "Tape SUPPRIMER pour confirmer" };

  const { data: withPhotos, error: photoError } = await supabase
    .from("meals")
    .select("photo_public_id, photo_url")
    .or("photo_public_id.not.is.null,photo_url.not.is.null");
  if (photoError) return { ok: false, error: photoError.message };

  let photosLeft = 0;
  for (const meal of withPhotos ?? []) {
    const ref = meal.photo_public_id
      ? { publicId: meal.photo_public_id, resourceType: "image" as const }
      : publicIdFromDeliveryUrl(meal.photo_url ?? "");
    if (!ref || !(await destroyAsset(ref.publicId, ref.resourceType))) photosLeft += 1;
  }

  const deleted = { meals: 0, workouts: 0, body_metrics: 0 };
  for (const table of ["meals", "workouts", "body_metrics"] as const) {
    const { count, error } = await supabase.from(table).delete({ count: "exact" }).not("id", "is", null);
    if (error) return { ok: false, error: `${table} : ${error.message}` };
    deleted[table] = count ?? 0;
  }

  revalidatePath("/settings");
  revalidatePath("/health");
  return { ok: true, deleted, photos: photosLeft };
}
