import { REVIEW_INTERVAL_DAYS } from "@hapaxio/shared/constants";
import type { QuizItem } from "@hapaxio/shared/database";

// Révision espacée des fiches de lecture (spec, agent Livres).
// La boîte i donne l'intervalle REVIEW_INTERVAL_DAYS[i] avant la prochaine révision.
//   « Je savais » : boîte suivante, plafonnée à la dernière.
//   « À revoir »  : retour en boîte 0, donc révision le lendemain.

const LAST_BOX = REVIEW_INTERVAL_DAYS.length - 1;

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function clampBox(box: unknown): number {
  const n = typeof box === "number" ? box : Number(box);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(LAST_BOX, Math.trunc(n)));
}

export function nextReview(box: unknown, knew: boolean, today: string): { box: number; next_review_at: string } {
  const nextBox = knew ? Math.min(clampBox(box) + 1, LAST_BOX) : 0;
  return { box: nextBox, next_review_at: addDaysIso(today, REVIEW_INTERVAL_DAYS[nextBox]) };
}

// next_review_at est une date AAAA-MM-JJ ; un timestamp complet est ramené à sa date.
export function reviewDate(item: Pick<QuizItem, "next_review_at">): string | null {
  const value = item.next_review_at;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  return value.slice(0, 10);
}

// Une question sans date valide est considérée comme à réviser (mieux vaut la montrer que la perdre).
export function isDue(item: Pick<QuizItem, "next_review_at">, today: string): boolean {
  const date = reviewDate(item);
  return date === null || date <= today;
}

export function asQuiz(value: unknown): QuizItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (q): q is QuizItem =>
      !!q && typeof q === "object" && typeof q.id === "string" && typeof q.question === "string" && typeof q.answer === "string",
  );
}

export function dueItems(quiz: unknown, today: string): QuizItem[] {
  return asQuiz(quiz).filter((q) => isDue(q, today));
}

// Applique une réponse à la question `questionId` ; renvoie null si elle n'existe pas.
// Les autres éléments (et champs inconnus) sont conservés tels quels.
export function applyReview(quiz: unknown, questionId: string, knew: boolean, today: string): unknown[] | null {
  if (!Array.isArray(quiz)) return null;
  let found = false;
  const updated = quiz.map((q) => {
    if (!q || typeof q !== "object" || (q as QuizItem).id !== questionId) return q;
    found = true;
    return { ...q, ...nextReview((q as QuizItem).box, knew, today) };
  });
  return found ? updated : null;
}
