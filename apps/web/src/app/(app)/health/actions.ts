"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { MealCorrection } from "@hapaxio/shared/database";
import { getSessionOrThrow } from "@/lib/auth";
import { destroyAsset, isInFolder, signedDeliveryUrl, verifyUploadResponse } from "@/lib/cloudinary";
import { requestFire } from "@/lib/fire";
import { todayParis } from "@/lib/format";
import { parseExercises } from "@/lib/workout-parse";
import { toFireSummary, type ActionResult } from "@/components/health/action-result";
import { MEASURE_KEYS } from "@/components/health/measures";

const NUTRITION_FIRE_TEXT = "Analyse les repas en attente.";

function fail(error: unknown, fallback = "Opération impossible"): ActionResult {
  if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Saisie invalide" };
  return { ok: false, error: error instanceof Error ? error.message : fallback };
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide");
const optionalNumber = (max: number) => z.number().min(0, "Valeur négative").max(max, "Valeur trop grande").nullable().optional();

// ---------------------------------------------------------------------------
// Repas
// ---------------------------------------------------------------------------

const MealPhotoInput = z.object({
  publicId: z.string().min(1).max(300),
  version: z.number().int().positive(),
  format: z.string().max(10).nullable(),
  signature: z.string().min(10).max(128),
});

export async function addMealPhoto(input: z.input<typeof MealPhotoInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const { publicId, version, format, signature } = MealPhotoInput.parse(input);
    if (!isInFolder(publicId, "meal")) return { ok: false, error: "Photo hors du dossier des repas" };
    if (!verifyUploadResponse(publicId, version, signature)) return { ok: false, error: "Envoi Cloudinary non reconnu" };

    const { error } = await supabase.from("meals").insert({
      photo_url: signedDeliveryUrl(publicId, version, format, "image"),
      photo_public_id: publicId,
      eaten_at: new Date().toISOString(),
      status: "pending_analysis",
    });
    if (error) return { ok: false, error: error.message };

    // Plusieurs photos dans la même minute : un seul déclenchement.
    const outcome = await requestFire(supabase, "nutrition", NUTRITION_FIRE_TEXT, { coalesceSeconds: 60 });
    revalidatePath("/health");
    return { ok: true, fire: toFireSummary(outcome) };
  } catch (err) {
    return fail(err);
  }
}

const MealTextInput = z.object({
  description: z.string().trim().min(2, "Décris le repas").max(1000),
  eatenAt: z.iso.datetime({ offset: true }).optional(),
});

export async function addMealText(input: z.input<typeof MealTextInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const { description, eatenAt } = MealTextInput.parse(input);
    const { error } = await supabase.from("meals").insert({
      description,
      eaten_at: eatenAt ?? new Date().toISOString(),
      status: "pending_analysis",
    });
    if (error) return { ok: false, error: error.message };
    const outcome = await requestFire(supabase, "nutrition", NUTRITION_FIRE_TEXT, { coalesceSeconds: 60 });
    revalidatePath("/health");
    return { ok: true, fire: toFireSummary(outcome) };
  } catch (err) {
    return fail(err);
  }
}

const CorrectionInput = z.object({
  id: z.uuid(),
  description: z.string().trim().max(1000).optional(),
  kcal: optionalNumber(10000),
  protein_g: optionalNumber(1000),
  carbs_g: optionalNumber(1000),
  fat_g: optionalNumber(1000),
});

// Champ vide = pas de correction pour ce champ (l'estimation s'applique). Tout vide = correction effacée.
export async function correctMeal(input: z.input<typeof CorrectionInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const data = CorrectionInput.parse(input);
    const correction: MealCorrection = {};
    if (data.description) correction.description = data.description;
    if (data.kcal != null) correction.kcal = Math.round(data.kcal);
    if (data.protein_g != null) correction.protein_g = data.protein_g;
    if (data.carbs_g != null) correction.carbs_g = data.carbs_g;
    if (data.fat_g != null) correction.fat_g = data.fat_g;

    const { error } = await supabase
      .from("meals")
      .update({ user_correction: Object.keys(correction).length > 0 ? correction : null })
      .eq("id", data.id);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/health");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteMeal(id: string): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const mealId = z.uuid().parse(id);
    const { data: meal } = await supabase.from("meals").select("photo_public_id").eq("id", mealId).maybeSingle();
    const { error } = await supabase.from("meals").delete().eq("id", mealId);
    if (error) return { ok: false, error: error.message };
    // Données de santé : la photo est supprimée de Cloudinary aussi (au mieux).
    if (meal?.photo_public_id) await destroyAsset(meal.photo_public_id, "image");
    revalidatePath("/health");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Séances
// ---------------------------------------------------------------------------

const rpe = z.number().int().min(1, "Effort entre 1 et 10").max(10, "Effort entre 1 et 10");
const duration = z.number().int().min(1, "Durée invalide").max(600, "Durée invalide");

const WorkoutInput = z.object({
  date: isoDate,
  status: z.enum(["planned", "done"]),
  type: z.string().trim().min(1, "Ligne 1 : le type de séance").max(120),
  exercisesText: z.string().max(2000),
  duration_min: duration.nullable().optional(),
  rpe: rpe.nullable().optional(),
  notes: z.string().trim().max(2000).optional(),
});

async function fireSport(supabase: Awaited<ReturnType<typeof getSessionOrThrow>>["supabase"], workoutId: string) {
  return requestFire(supabase, "sport", `Séance enregistrée : ${workoutId}. Fais un retour court.`);
}

export async function createWorkout(input: z.input<typeof WorkoutInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const data = WorkoutInput.parse(input);
    // L'analyse est refaite côté serveur : le navigateur n'envoie que le texte saisi.
    const exercises = parseExercises(data.exercisesText);
    const done = data.status === "done";
    if (done && data.date > todayParis()) return { ok: false, error: "Une séance faite ne peut pas être dans le futur" };

    const { data: row, error } = await supabase
      .from("workouts")
      .insert({
        date: data.date,
        status: data.status,
        type: data.type,
        exercises,
        duration_min: data.duration_min ?? null,
        rpe: done ? (data.rpe ?? null) : null,
        notes: data.notes || null,
      })
      .select("id")
      .single();
    if (error || !row) return { ok: false, error: error?.message ?? "Enregistrement impossible" };

    revalidatePath("/health");
    if (!done) return { ok: true };
    return { ok: true, fire: toFireSummary(await fireSport(supabase, row.id)) };
  } catch (err) {
    return fail(err);
  }
}

const CompleteInput = z.object({
  id: z.uuid(),
  rpe,
  duration_min: duration.nullable().optional(),
  notes: z.string().trim().max(2000).optional(),
});

export async function completeWorkout(input: z.input<typeof CompleteInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const data = CompleteInput.parse(input);
    const update: { status: "done"; rpe: number; date?: string; duration_min?: number; notes?: string } = {
      status: "done",
      rpe: data.rpe,
    };
    // Séance prévue plus tard mais faite aujourd'hui : on la date d'aujourd'hui.
    const today = todayParis();
    const { data: current } = await supabase.from("workouts").select("date").eq("id", data.id).maybeSingle();
    if (current && current.date > today) update.date = today;
    if (data.duration_min) update.duration_min = data.duration_min;
    if (data.notes) update.notes = data.notes;

    const { data: row, error } = await supabase.from("workouts").update(update).eq("id", data.id).select("id").single();
    if (error || !row) return { ok: false, error: error?.message ?? "Séance introuvable" };
    revalidatePath("/health");
    return { ok: true, fire: toFireSummary(await fireSport(supabase, row.id)) };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteWorkout(id: string): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const { error } = await supabase.from("workouts").delete().eq("id", z.uuid().parse(id));
    if (error) return { ok: false, error: error.message };
    revalidatePath("/health");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Suivi corporel
// ---------------------------------------------------------------------------

const MetricInput = z.object({
  date: isoDate,
  weight_kg: z.number().min(20, "Poids invalide").max(400, "Poids invalide").nullable().optional(),
  measures: z.partialRecord(z.enum(MEASURE_KEYS), z.number().min(1).max(400)).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export async function addBodyMetric(input: z.input<typeof MetricInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const data = MetricInput.parse(input);
    const measures = Object.fromEntries(Object.entries(data.measures ?? {}).filter(([, v]) => typeof v === "number"));
    if (data.weight_kg == null && Object.keys(measures).length === 0) {
      return { ok: false, error: "Renseigne le poids ou au moins une mesure" };
    }
    if (data.date > todayParis()) return { ok: false, error: "Date dans le futur" };

    const { error } = await supabase.from("body_metrics").insert({
      date: data.date,
      weight_kg: data.weight_kg ?? null,
      measures,
      notes: data.notes || null,
    });
    if (error) return { ok: false, error: error.message };
    revalidatePath("/health");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteBodyMetric(id: string): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const { error } = await supabase.from("body_metrics").delete().eq("id", z.uuid().parse(id));
    if (error) return { ok: false, error: error.message };
    revalidatePath("/health");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
