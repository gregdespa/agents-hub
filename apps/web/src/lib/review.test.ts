import { describe, expect, it } from "vitest";
import { applyReview, asQuiz, clampBox, dueItems, isDue, nextReview } from "./review";

const TODAY = "2026-10-20";

describe("nextReview", () => {
  it("je savais : boîte suivante et intervalle 1, 3, 7, 21 jours", () => {
    expect(nextReview(0, true, TODAY)).toEqual({ box: 1, next_review_at: "2026-10-23" });
    expect(nextReview(1, true, TODAY)).toEqual({ box: 2, next_review_at: "2026-10-27" });
    expect(nextReview(2, true, TODAY)).toEqual({ box: 3, next_review_at: "2026-11-10" });
  });

  it("je savais : plafonné à la dernière boîte", () => {
    expect(nextReview(3, true, TODAY)).toEqual({ box: 3, next_review_at: "2026-11-10" });
    expect(nextReview(9, true, TODAY)).toEqual({ box: 3, next_review_at: "2026-11-10" });
  });

  it("à revoir : boîte 0, demain", () => {
    expect(nextReview(3, false, TODAY)).toEqual({ box: 0, next_review_at: "2026-10-21" });
    expect(nextReview(0, false, TODAY)).toEqual({ box: 0, next_review_at: "2026-10-21" });
  });

  it("boîte invalide ramenée à 0", () => {
    expect(clampBox(undefined)).toBe(0);
    expect(clampBox(-2)).toBe(0);
    expect(clampBox("2")).toBe(2);
    expect(nextReview(null, true, TODAY).box).toBe(1);
  });

  it("passe les fins de mois et d'année", () => {
    expect(nextReview(2, true, "2026-12-20")).toEqual({ box: 3, next_review_at: "2027-01-10" });
  });
});

describe("isDue / dueItems", () => {
  const quiz = [
    { id: "q1", question: "?", answer: "!", next_review_at: "2026-10-19", box: 1 },
    { id: "q2", question: "?", answer: "!", next_review_at: "2026-10-20", box: 1 },
    { id: "q3", question: "?", answer: "!", next_review_at: "2026-10-21", box: 1 },
    { id: "q4", question: "?", answer: "!", next_review_at: "2026-10-20T08:00:00Z", box: 0 },
    { id: "q5", question: "?", answer: "!", next_review_at: "", box: 0 },
    { question: "sans id", answer: "!" },
  ];

  it("échéance aujourd'hui ou avant", () => {
    expect(dueItems(quiz, TODAY).map((q) => q.id)).toEqual(["q1", "q2", "q4", "q5"]);
    expect(isDue({ next_review_at: "2026-10-21" }, TODAY)).toBe(false);
  });

  it("ignore un quiz mal formé", () => {
    expect(dueItems(null, TODAY)).toEqual([]);
    expect(asQuiz(quiz)).toHaveLength(5);
  });
});

describe("applyReview", () => {
  const quiz = [
    { id: "q1", question: "A ?", answer: "a", next_review_at: "2026-10-20", box: 1, extra: "gardé" },
    { id: "q2", question: "B ?", answer: "b", next_review_at: "2026-10-20", box: 2 },
  ];

  it("met à jour seulement la question visée", () => {
    const out = applyReview(quiz, "q1", true, TODAY);
    expect(out).toEqual([
      { id: "q1", question: "A ?", answer: "a", next_review_at: "2026-10-27", box: 2, extra: "gardé" },
      quiz[1],
    ]);
    expect(quiz[0].box).toBe(1);
  });

  it("à revoir", () => {
    expect(applyReview(quiz, "q2", false, TODAY)?.[1]).toMatchObject({ box: 0, next_review_at: "2026-10-21" });
  });

  it("question introuvable", () => {
    expect(applyReview(quiz, "nope", true, TODAY)).toBeNull();
    expect(applyReview("x", "q1", true, TODAY)).toBeNull();
  });
});
