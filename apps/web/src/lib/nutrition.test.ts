import { describe, expect, it } from "vitest";
import { dayTotals, effectiveMeal, parseNutritionTarget, progress, toNumber, type MealInput } from "./nutrition";

function meal(overrides: Partial<MealInput> = {}): MealInput {
  return {
    description: "Pâtes au poulet",
    kcal: 650,
    kcal_low: 550,
    kcal_high: 750,
    protein_g: 35,
    carbs_g: 80,
    fat_g: 18,
    confidence: 0.8,
    status: "analyzed",
    user_correction: null,
    ...overrides,
  };
}

describe("effectiveMeal", () => {
  it("garde l'estimation sans correction", () => {
    const eff = effectiveMeal(meal());
    expect(eff.kcal).toBe(650);
    expect(eff.kcalLow).toBe(550);
    expect(eff.kcalHigh).toBe(750);
    expect(eff.corrected).toBe(false);
    expect(eff.lowConfidence).toBe(false);
  });

  it("la correction l'emporte toujours, champ par champ", () => {
    const eff = effectiveMeal(meal({ user_correction: { kcal: 500, protein_g: 40, description: "Pâtes, petite part" } }));
    expect(eff.kcal).toBe(500);
    expect(eff.protein_g).toBe(40);
    expect(eff.carbs_g).toBe(80);
    expect(eff.description).toBe("Pâtes, petite part");
    expect(eff.corrected).toBe(true);
    expect(eff.correctedFields.sort()).toEqual(["description", "kcal", "protein_g"]);
    // La fourchette de l'estimation n'a plus de sens.
    expect(eff.kcalLow).toBeNull();
    expect(eff.kcalHigh).toBeNull();
  });

  it("une correction à zéro est une vraie valeur", () => {
    expect(effectiveMeal(meal({ user_correction: { fat_g: 0 } })).fat_g).toBe(0);
  });

  it("ignore les corrections invalides ou vides", () => {
    const eff = effectiveMeal(meal({ user_correction: { description: "  ", kcal: -5 } as never }));
    expect(eff.corrected).toBe(false);
    expect(eff.kcal).toBe(650);
  });

  it("signale une confiance faible, sauf si les calories sont corrigées", () => {
    expect(effectiveMeal(meal({ confidence: 0.4 })).lowConfidence).toBe(true);
    expect(effectiveMeal(meal({ confidence: 0.6 })).lowConfidence).toBe(false);
    expect(effectiveMeal(meal({ confidence: 0.4, user_correction: { kcal: 600 } })).lowConfidence).toBe(false);
  });

  it("repas en attente d'analyse", () => {
    const eff = effectiveMeal(
      meal({ status: "pending_analysis", kcal: null, kcal_low: null, kcal_high: null, confidence: null }),
    );
    expect(eff.pending).toBe(true);
    expect(eff.kcal).toBeNull();
    expect(eff.lowConfidence).toBe(false);
  });

  it("accepte les numeric renvoyés en chaîne", () => {
    expect(effectiveMeal(meal({ protein_g: "12.5" as never })).protein_g).toBe(12.5);
  });
});

describe("dayTotals", () => {
  it("additionne les valeurs effectives", () => {
    const totals = dayTotals([
      meal(),
      meal({ kcal: 300, protein_g: 10, carbs_g: 40.25, fat_g: 10, user_correction: { kcal: 350 } }),
    ]);
    expect(totals.kcal).toBe(1000);
    expect(totals.protein_g).toBe(45);
    expect(totals.carbs_g).toBe(120.3);
    expect(totals.meals).toBe(2);
    expect(totals.incomplete).toBe(0);
  });

  it("compte les repas sans calories connues", () => {
    const totals = dayTotals([meal(), meal({ status: "pending_analysis", kcal: null, protein_g: null })]);
    expect(totals.kcal).toBe(650);
    expect(totals.incomplete).toBe(1);
  });

  it("journée vide", () => {
    expect(dayTotals([])).toEqual({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, meals: 0, incomplete: 0 });
  });
});

describe("parseNutritionTarget", () => {
  it("lit les objectifs renseignés", () => {
    expect(parseNutritionTarget({ kcal: 2400, protein_g: "150", carbs_g: null })).toEqual({ kcal: 2400, protein_g: 150 });
  });
  it("n'invente rien", () => {
    expect(parseNutritionTarget({})).toBeNull();
    expect(parseNutritionTarget(null)).toBeNull();
    expect(parseNutritionTarget([1, 2])).toBeNull();
  });
});

describe("progress", () => {
  it("borne à 100 et signale le dépassement", () => {
    expect(progress(1200, 2400)).toEqual({ percent: 50, over: false });
    expect(progress(3000, 2400)).toEqual({ percent: 100, over: true });
    expect(progress(10, 0)).toEqual({ percent: 0, over: false });
  });
});

describe("toNumber", () => {
  it("normalise", () => {
    expect(toNumber("60,5")).toBe(60.5);
    expect(toNumber("")).toBeNull();
    expect(toNumber(Number.NaN)).toBeNull();
    expect(toNumber(undefined)).toBeNull();
  });
});
