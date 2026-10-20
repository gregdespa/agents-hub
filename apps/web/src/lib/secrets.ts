import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Compare une valeur reçue à un secret, à temps constant.
// Empreintes de même longueur : la comparaison ne révèle ni le secret ni sa longueur.
export function secretMatches(given: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || given === null || given === undefined) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

// Vérifie un en-tête « Authorization: Bearer <secret> » (routes cron, ingestion, push).
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!header?.startsWith("Bearer ")) return false;
  return secretMatches(header.slice("Bearer ".length), secret);
}
