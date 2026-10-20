// Mesures corporelles facultatives (body_metrics.measures, en cm).
export const MEASURE_KEYS = ["waist_cm", "hips_cm", "chest_cm", "arm_cm", "thigh_cm"] as const;
export type MeasureKey = (typeof MEASURE_KEYS)[number];

export const MEASURE_LABELS: Record<MeasureKey, string> = {
  waist_cm: "Tour de taille",
  hips_cm: "Hanches",
  chest_cm: "Poitrine",
  arm_cm: "Bras",
  thigh_cm: "Cuisse",
};

// Lecture défensive du jsonb : les clés inconnues (écrites par un agent) sont affichées telles quelles.
export function readMeasures(value: unknown): { key: string; label: string; value: number }[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]))
    .map(([key, v]) => ({ key, label: MEASURE_LABELS[key as MeasureKey] ?? key.replace(/_cm$/, ""), value: v }));
}
