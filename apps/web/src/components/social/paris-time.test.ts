import { describe, expect, it } from "vitest";
import { isoToParisLocal, mondayOf, parisDay, parisLocalToIso } from "./paris-time";

describe("heure de Paris", () => {
  it("convertit une saisie d'été (UTC+2) et d'hiver (UTC+1)", () => {
    expect(parisLocalToIso("2026-07-01T09:30")).toBe("2026-07-01T07:30:00.000Z");
    expect(parisLocalToIso("2026-12-01T09:30")).toBe("2026-12-01T08:30:00.000Z");
  });

  it("fait l'aller-retour", () => {
    for (const local of ["2026-10-25T01:30", "2026-10-25T12:00", "2027-03-28T18:45"]) {
      expect(isoToParisLocal(parisLocalToIso(local))).toBe(local);
    }
  });

  it("refuse une saisie invalide", () => {
    expect(parisLocalToIso("")).toBeNull();
    expect(parisLocalToIso("20/10/2026 14:00")).toBeNull();
  });

  it("place un horodatage dans le bon jour de Paris", () => {
    expect(parisDay("2026-10-20T22:30:00Z")).toBe("2026-10-21");
  });

  it("trouve le lundi de la semaine", () => {
    expect(mondayOf("2026-10-20")).toBe("2026-10-19");
    expect(mondayOf("2026-10-25")).toBe("2026-10-19");
    expect(mondayOf("2026-10-19")).toBe("2026-10-19");
  });
});
