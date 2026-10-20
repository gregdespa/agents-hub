// Liens écrits par les agents : ce sont des données. On n'accepte qu'un chemin interne ou une URL http(s).
export type SafeLink = { href: string; external: boolean };

export function safeLink(value: string | null | undefined): SafeLink | null {
  if (!value) return null;
  const link = value.trim();
  if (link.startsWith("/") && !link.startsWith("//") && !link.startsWith("/\\")) return { href: link, external: false };
  try {
    const url = new URL(link);
    if (url.protocol === "https:" || url.protocol === "http:") return { href: url.toString(), external: true };
  } catch {
    // URL invalide
  }
  return null;
}

export function openExternal(href: string) {
  window.open(href, "_blank", "noopener,noreferrer");
}
