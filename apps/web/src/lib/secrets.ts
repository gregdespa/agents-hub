import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Vérifie un en-tête « Authorization: Bearer <secret> » (routes cron et ingestion).
// Empreintes de même longueur : comparaison à temps constant sans révéler la longueur du secret.
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const given = createHash("sha256").update(header.slice("Bearer ".length)).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(given, expected);
}
