import type { Json, MealCorrection, MealRow } from "@hapaxio/shared/database";

// Valeurs effectives d'un repas : la correction de l'utilisateur l'emporte toujours sur l'estimation.

export const LOW_CONFIDENCE = 0.6;

export const MACRO_KEYS = ["protein_g", "carbs_g", "fat_g"] as const;
export type MacroKey = (typeof MACRO_KEYS)[number];
export const NUTRIENT_KEYS = ["kcal", ...MACRO_KEYS] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  kcal: "Calories",
  protein_g: "Protéines",
  carbs_g: "Glucides",
  fat_g: "Lipides",
};

export type MealInput = Pick<
  MealRow,
  | "description"
  | "kcal"
  | "kcal_low"
  | "kcal_high"
  | "protein_g"
  | "carbs_g"
  | "fat_g"
  | "confidence"
  | "status"
  | "user_correction"
>;

export type EffectiveMeal = {
  description: string | null;
  kcal: number | null;
  // Fourchette de l'estimation ; absente quand les calories ont été corrigées.
  kcalLow: number | null;
  kcalHigh: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  confidence: number | null;
  corrected: boolean;
  correctedFields: (keyof MealCorrection)[];
  pending: boolean;
  lowConfidence: boolean;
};

// PostgREST renvoie les numeric en nombre, parfois en chaîne : on normalise.
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function normalizeCorrection(raw: unknown): MealCorrection {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const out: MealCorrection = {};
  if (typeof record.description === "string" && record.description.trim() !== "") {
    out.description = record.description.trim();
  }
  for (const key of NUTRIENT_KEYS) {
    const n = toNumber(record[key]);
    if (n !== null && n >= 0) out[key] = n;
  }
  return out;
}

export function effectiveMeal(meal: MealInput): EffectiveMeal {
  const correction = normalizeCorrection(meal.user_correction);
  const correctedFields = Object.keys(correction) as (keyof MealCorrection)[];
  const kcalCorrected = correction.kcal !== undefined;
  const corrected = correctedFields.length > 0;
  const confidence = toNumber(meal.confidence);
  const pending = meal.status === "pending_analysis";

  return {
    description: correction.description ?? meal.description ?? null,
    kcal: correction.kcal ?? toNumber(meal.kcal),
    kcalLow: kcalCorrected ? null : toNumber(meal.kcal_low),
    kcalHigh: kcalCorrected ? null : toNumber(meal.kcal_high),
    protein_g: correction.protein_g ?? toNumber(meal.protein_g),
    carbs_g: correction.carbs_g ?? toNumber(meal.carbs_g),
    fat_g: correction.fat_g ?? toNumber(meal.fat_g),
    confidence,
    corrected,
    correctedFields,
    pending,
    // Une estimation corrigée par l'utilisateur n'a plus besoin de confirmation.
    lowConfidence: !pending && !kcalCorrected && confidence !== null && confidence < LOW_CONFIDENCE,
  };
}

export type DayTotals = Record<NutrientKey, number> & {
  meals: number;
  // Repas sans calories connues (analyse en cours, ou non estimés) : le total est partiel.
  incomplete: number;
};

export function dayTotals(meals: MealInput[]): DayTotals {
  const totals: DayTotals = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, meals: meals.length, incomplete: 0 };
  for (const meal of meals) {
    const eff = effectiveMeal(meal);
    if (eff.kcal === null) totals.incomplete += 1;
    for (const key of NUTRIENT_KEYS) totals[key] += eff[key] ?? 0;
  }
  for (const key of MACRO_KEYS) totals[key] = Math.round(totals[key] * 10) / 10;
  totals.kcal = Math.round(totals.kcal);
  return totals;
}

export type NutritionTarget = Partial<Record<NutrientKey, number>>;

// goals.target (domain=nutrition) : {kcal, protein_g, carbs_g, fat_g}. Rien n'est inventé : null si vide.
export function parseNutritionTarget(target: Json | null | undefined): NutritionTarget | null {
  if (!target || typeof target !== "object" || Array.isArray(target)) return null;
  const out: NutritionTarget = {};
  for (const key of NUTRIENT_KEYS) {
    const n = toNumber((target as Record<string, unknown>)[key]);
    if (n !== null && n > 0) out[key] = n;
  }
  return Object.keys(out).length > 0 ? out : null;
}

// Pourcentage pour une barre de progression (borné à 100) et dépassement éventuel.
export function progress(value: number, target: number) {
  if (!(target > 0)) return { percent: 0, over: false };
  const ratio = value / target;
  return { percent: Math.min(100, Math.round(ratio * 100)), over: ratio > 1 };
}

export function formatQuantity(value: number | null, unit: "kcal" | "g"): string {
  if (value === null) return "—";
  const rounded = unit === "kcal" ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded.toLocaleString("fr-FR")} ${unit}`;
}
