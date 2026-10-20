import { describe, expect, it } from "vitest";
import {
  asExercises,
  formatExercise,
  formatSets,
  parseExercise,
  parseExercises,
  parseWorkoutText,
  splitExercises,
} from "./workout-parse";

describe("parseExercises", () => {
  it("exemple de la spec", () => {
    expect(parseExercises("Squat 3x8 60kg, Pompes 3x12")).toEqual([
      { name: "Squat", sets: [{ reps: 8, load_kg: 60 }, { reps: 8, load_kg: 60 }, { reps: 8, load_kg: 60 }] },
      { name: "Pompes", sets: [{ reps: 12 }, { reps: 12 }, { reps: 12 }] },
    ]);
  });

  it("noms en plusieurs mots, × et espaces", () => {
    expect(parseExercises("Développé couché 4 × 6 80 kg")).toEqual([
      { name: "Développé couché", sets: Array(4).fill({ reps: 6, load_kg: 80 }) },
    ]);
  });

  it("virgule décimale sans casser la séparation", () => {
    expect(parseExercises("Curl 3x10 12,5kg, Dips 3x8")).toEqual([
      { name: "Curl", sets: Array(3).fill({ reps: 10, load_kg: 12.5 }) },
      { name: "Dips", sets: Array(3).fill({ reps: 8 }) },
    ]);
  });

  it("formes compactes 3x8x60 et 3x8@60, charge avec @", () => {
    expect(parseExercises("Squat 3x8x60; Fentes 2x10@20; Rowing 3x10 @ 40")).toEqual([
      { name: "Squat", sets: Array(3).fill({ reps: 8, load_kg: 60 }) },
      { name: "Fentes", sets: Array(2).fill({ reps: 10, load_kg: 20 }) },
      { name: "Rowing", sets: Array(3).fill({ reps: 10, load_kg: 40 }) },
    ]);
  });

  it("« 3 séries de 8 à 60 kg »", () => {
    expect(parseExercises("Squat 3 séries de 8 à 60 kg")).toEqual([
      { name: "Squat", sets: Array(3).fill({ reps: 8, load_kg: 60 }) },
    ]);
  });

  it("répétitions variables 8/8/6", () => {
    expect(parseExercises("Squat 8/8/6 70kg")).toEqual([
      {
        name: "Squat",
        sets: [
          { reps: 8, load_kg: 70 },
          { reps: 8, load_kg: 70 },
          { reps: 6, load_kg: 70 },
        ],
      },
    ]);
  });

  it("durées : 3x45s, 2min", () => {
    expect(parseExercises("Gainage 3x45s, Corde à sauter 2min")).toEqual([
      { name: "Gainage", sets: Array(3).fill({ duration_s: 45 }) },
      { name: "Corde à sauter", sets: [{ duration_s: 120 }] },
    ]);
  });

  it("« max » et nombre seul", () => {
    expect(parseExercises("Tractions 3xmax, Burpees 20")).toEqual([
      { name: "Tractions", sets: [{}, {}, {}] },
      { name: "Burpees", sets: [{ reps: 20 }] },
    ]);
  });

  it("exercice sans quantité", () => {
    expect(parseExercises("Étirements")).toEqual([{ name: "Étirements", sets: [] }]);
  });

  it("quantités avant le nom", () => {
    expect(parseExercises("3x8 squat")).toEqual([{ name: "Squat", sets: Array(3).fill({ reps: 8 }) }]);
  });

  it("séparateurs multiples et segments vides", () => {
    expect(parseExercises(" , Squat 5x5 ;; + ,")).toHaveLength(1);
    expect(splitExercises("A 3x8 + B 3x8\nC")).toEqual(["A 3x8", "B 3x8", "C"]);
  });

  it("plafonne le nombre de séries", () => {
    expect(parseExercises("Pompes 500x1")[0].sets).toHaveLength(30);
  });

  it("signale les morceaux ignorés", () => {
    expect(parseExercise("Squat 3x8 60kg lent")?.ignored).toEqual(["lent"]);
    expect(parseExercise("Squat 3x8 à 60kg")?.ignored).toEqual([]);
  });

  it("ligne vide", () => {
    expect(parseExercises("")).toEqual([]);
  });
});

describe("parseWorkoutText", () => {
  it("deux lignes : type puis exercices", () => {
    expect(parseWorkoutText("Haut du corps\nPompes 3x12, Dips 3x8")).toEqual({
      type: "Haut du corps",
      exercises: [
        { name: "Pompes", sets: Array(3).fill({ reps: 12 }) },
        { name: "Dips", sets: Array(3).fill({ reps: 8 }) },
      ],
    });
  });
});

describe("formatSets / formatExercise", () => {
  it("regroupe les séries identiques", () => {
    expect(
      formatSets([
        { reps: 8, load_kg: 60 },
        { reps: 8, load_kg: 60 },
        { reps: 6, load_kg: 62.5 },
      ]),
    ).toBe("2 × 8 à 60 kg, 1 × 6 à 62,5 kg");
  });

  it("durées et séries vides", () => {
    expect(formatSets([{ duration_s: 45 }, { duration_s: 45 }])).toBe("2 × 45 s");
    expect(formatSets([{ duration_s: 120 }])).toBe("1 × 2 min");
    expect(formatSets([{}, {}])).toBe("2 séries");
    expect(formatSets([])).toBe("");
  });

  it("aller-retour avec l'analyse", () => {
    const [ex] = parseExercises("Squat 3x8 60kg");
    expect(formatExercise(ex)).toBe("Squat — 3 × 8 à 60 kg");
    expect(formatExercise({ name: "Étirements", sets: [] })).toBe("Étirements");
  });
});

describe("asExercises", () => {
  it("lit défensivement le jsonb", () => {
    expect(asExercises(null)).toEqual([]);
    expect(asExercises([{ name: "Squat" }, { foo: 1 }, "x"])).toEqual([{ name: "Squat", sets: [] }]);
  });
});
