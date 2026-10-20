import { TIMEZONE } from "@hapaxio/shared/constants";

// Dates affichées en Europe/Paris, en français.

export function todayParis(now: Date = new Date()): string {
  // AAAA-MM-JJ dans le fuseau de l'utilisateur
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatDate(value: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  if (!value) return "";
  const d = typeof value === "string" && value.length === 10 ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return new Intl.DateTimeFormat("fr-FR", { timeZone: TIMEZONE, day: "numeric", month: "short", ...opts }).format(d);
}

export function formatDateTime(value: string | Date | null | undefined) {
  return formatDate(value, { hour: "2-digit", minute: "2-digit" });
}

export function formatTime(value: string | Date | null | undefined) {
  if (!value) return "";
  return new Intl.DateTimeFormat("fr-FR", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(
    new Date(value),
  );
}

export function formatRelative(value: string | Date | null | undefined, now: Date = new Date()) {
  if (!value) return "jamais";
  const diff = (new Date(value).getTime() - now.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  return rtf.format(Math.round(diff / 86400), "day");
}

// Bornes UTC du jour courant à Paris, pour filtrer des timestamptz.
export function parisDayRange(isoDate: string = todayParis()) {
  const start = parisMidnight(isoDate);
  const end = parisMidnight(addDays(isoDate, 1));
  return { start: start.toISOString(), end: end.toISOString() };
}

function parisOffsetMinutes(at: Date): number {
  // "GMT+02:00" / "GMT+01:00" / "GMT"
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = name?.match(/GMT([+-])(\d{2}):(\d{2})/);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

function parisMidnight(isoDate: string): Date {
  const utcMidnight = new Date(`${isoDate}T00:00:00Z`);
  // L'offset à minuit peut différer de celui de la veille (changement d'heure) : on le recalcule.
  const guess = new Date(utcMidnight.getTime() - parisOffsetMinutes(utcMidnight) * 60_000);
  return new Date(utcMidnight.getTime() - parisOffsetMinutes(guess) * 60_000);
}
