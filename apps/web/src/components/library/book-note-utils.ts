// Lecture défensive des jsonb écrits par l'agent Livres (key_ideas, practices) : chaînes ou objets simples.
export function asTextList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        const main = ["title", "idea", "text", "name", "practice"].map((k) => record[k]).find((v) => typeof v === "string");
        const detail = ["detail", "description", "how", "why"].map((k) => record[k]).find((v) => typeof v === "string");
        if (typeof main === "string") return typeof detail === "string" ? `${main} — ${detail}` : main;
      }
      return "";
    })
    .filter(Boolean);
}

export const BASIS_LABELS = {
  provided_text: { title: "D'après le texte fourni", detail: "La fiche s'appuie sur le fichier que tu as ajouté." },
  general_knowledge: {
    title: "Connaissances générales",
    detail: "Sans texte fourni : les détails peuvent être incomplets ou approximatifs.",
  },
} as const;
