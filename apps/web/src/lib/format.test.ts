import { describe, expect, it } from "vitest";
import { addDays, parisDayRange, todayParis } from "./format";

// Changements d'heure 2026 à Paris : passage à l'heure d'été le dimanche 29 mars (02:00 -> 03:00),
// retour à l'heure d'hiver le dimanche 25 octobre (03:00 -> 02:00).

const hours = (r: { start: string; end: string }) => (Date.parse(r.end) - Date.parse(r.start)) / 3_600_000;

describe("parisDayRange", () => {
  it("jour ordinaire en hiver : minuit Paris = 23:00 UTC la veille, 24 h", () => {
    const r = parisDayRange("2026-01-15");
    expect(r).toEqual({ start: "2026-01-14T23:00:00.000Z", end: "2026-01-15T23:00:00.000Z" });
    expect(hours(r)).toBe(24);
  });

  it("jour ordinaire en été : minuit Paris = 22:00 UTC la veille, 24 h", () => {
    const r = parisDayRange("2026-07-01");
    expect(r).toEqual({ start: "2026-06-30T22:00:00.000Z", end: "2026-07-01T22:00:00.000Z" });
    expect(hours(r)).toBe(24);
  });

  it("veille du passage à l'heure d'été (28 mars) : 24 h, fin à minuit heure d'hiver", () => {
    const r = parisDayRange("2026-03-28");
    expect(r).toEqual({ start: "2026-03-27T23:00:00.000Z", end: "2026-03-28T23:00:00.000Z" });
    expect(hours(r)).toBe(24);
  });

  it("jour du passage à l'heure d'été (29 mars) : 23 h", () => {
    const r = parisDayRange("2026-03-29");
    expect(r).toEqual({ start: "2026-03-28T23:00:00.000Z", end: "2026-03-29T22:00:00.000Z" });
    expect(hours(r)).toBe(23);
  });

  it("lendemain du passage à l'heure d'été (30 mars) : 24 h en heure d'été", () => {
    const r = parisDayRange("2026-03-30");
    expect(r).toEqual({ start: "2026-03-29T22:00:00.000Z", end: "2026-03-30T22:00:00.000Z" });
    expect(hours(r)).toBe(24);
  });

  it("veille du retour à l'heure d'hiver (24 octobre) : 24 h, fin à minuit heure d'été", () => {
    const r = parisDayRange("2026-10-24");
    expect(r).toEqual({ start: "2026-10-23T22:00:00.000Z", end: "2026-10-24T22:00:00.000Z" });
    expect(hours(r)).toBe(24);
  });

  it("jour du retour à l'heure d'hiver (25 octobre) : 25 h", () => {
    const r = parisDayRange("2026-10-25");
    expect(r).toEqual({ start: "2026-10-24T22:00:00.000Z", end: "2026-10-25T23:00:00.000Z" });
    expect(hours(r)).toBe(25);
  });

  it("lendemain du retour à l'heure d'hiver (26 octobre) : 24 h en heure d'hiver", () => {
    const r = parisDayRange("2026-10-26");
    expect(r).toEqual({ start: "2026-10-25T23:00:00.000Z", end: "2026-10-26T23:00:00.000Z" });
    expect(hours(r)).toBe(24);
  });

  it("les jours consécutifs se touchent sans trou ni chevauchement autour des changements d'heure", () => {
    for (const day of ["2026-03-28", "2026-03-29", "2026-10-24", "2026-10-25"]) {
      expect(parisDayRange(day).end).toBe(parisDayRange(addDays(day, 1)).start);
    }
  });
});

describe("todayParis", () => {
  it("bascule à minuit heure de Paris, pas à minuit UTC", () => {
    expect(todayParis(new Date("2026-10-24T21:59:59Z"))).toBe("2026-10-24");
    expect(todayParis(new Date("2026-10-24T22:00:00Z"))).toBe("2026-10-25");
    expect(todayParis(new Date("2026-10-25T22:30:00Z"))).toBe("2026-10-25");
    expect(todayParis(new Date("2026-10-25T23:00:00Z"))).toBe("2026-10-26");
    expect(todayParis(new Date("2026-03-28T22:59:59Z"))).toBe("2026-03-28");
    expect(todayParis(new Date("2026-03-28T23:00:00Z"))).toBe("2026-03-29");
  });
});

describe("addDays", () => {
  it("traverse les changements d'heure et les fins de mois", () => {
    expect(addDays("2026-03-28", 1)).toBe("2026-03-29");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});
