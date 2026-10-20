import type { BriefingPlan, Json } from "@hapaxio/shared/database";

// Le plan est écrit par Jarvis (jsonb) : on le relit prudemment, sans supposer qu'il est bien formé.
export type PlanBlock = { start: string; end: string | null; title: string };
export type ReviewQuestion = { question: string };
export type NormalizedPlan = { priorities: string[]; blocks: PlanBlock[]; reviewQuestions: ReviewQuestion[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// "9:00", "09h00", "9h" -> "09:00" ; null si illisible.
export function normalizeTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^(\d{1,2})\s*[:hH]\s*(\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function normalizePlan(value: BriefingPlan | Json | null | undefined): NormalizedPlan {
  const empty: NormalizedPlan = { priorities: [], blocks: [], reviewQuestions: [] };
  const plan: unknown = value;
  if (!isRecord(plan)) return empty;

  const priorities = Array.isArray(plan.priorities)
    ? (plan.priorities as unknown[]).filter((p): p is string => typeof p === "string" && p.trim() !== "").slice(0, 3)
    : [];

  const blocks: PlanBlock[] = [];
  if (Array.isArray(plan.blocks)) {
    for (const b of plan.blocks as unknown[]) {
      if (!isRecord(b) || typeof b.title !== "string") continue;
      const start = normalizeTime(b.start);
      if (!start) continue;
      blocks.push({ start, end: normalizeTime(b.end), title: b.title });
    }
    blocks.sort((a, b) => a.start.localeCompare(b.start));
  }

  const reviewQuestions: ReviewQuestion[] = Array.isArray(plan.review_questions)
    ? (plan.review_questions as unknown[])
        .filter((q): q is Record<string, unknown> => isRecord(q) && typeof q.question === "string")
        .map((q) => ({ question: q.question as string }))
    : [];

  return { priorities, blocks, reviewQuestions };
}

export type BlockState = "past" | "current" | "upcoming";

// État de chaque bloc par rapport à l'heure courante (HH:MM, Paris). Sans heure de fin,
// un bloc dure jusqu'au début du suivant.
export function blockStates(blocks: PlanBlock[], nowHM: string | null): BlockState[] {
  return blocks.map((block, i) => {
    if (!nowHM) return "upcoming";
    const end = block.end ?? blocks[i + 1]?.start ?? "24:00";
    if (nowHM >= end) return "past";
    if (nowHM >= block.start) return "current";
    return "upcoming";
  });
}
