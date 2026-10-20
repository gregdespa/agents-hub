// Limites de caractères indicatives par plateforme (affichage du compteur dans l'éditeur).
export const PLATFORM_CHAR_LIMITS: Record<string, number> = {
  linkedin: 3000,
  x: 280,
  threads: 500,
  bluesky: 300,
  instagram: 2200,
  tiktok: 2200,
  facebook: 5000,
  youtube: 5000,
};

export function charLimit(platform: string): number | null {
  return PLATFORM_CHAR_LIMITS[platform] ?? null;
}
