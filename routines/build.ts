// Génère routines/dist/<slug>.txt = règles communes + prompt de l'agent, prêt à coller dans claude.ai.
// Usage : node routines/build.ts   (Node 22, sans dépendance ; TypeScript exécuté par suppression des types)

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SLUGS = ["jarvis", "veille", "leads", "stage", "social", "nutrition", "sport", "livres"] as const;
const MARKER = "<!-- prompt -->";

const here = dirname(fileURLToPath(import.meta.url));
const distDir = join(here, "dist");

// Tout ce qui suit le marqueur est le texte de la routine ; ce qui précède (configuration) reste dans le dépôt.
function promptPart(file: string): string {
  const source = readFileSync(join(here, file), "utf8");
  const at = source.indexOf(MARKER);
  if (at === -1) throw new Error(`${file} : marqueur ${MARKER} absent`);
  return source.slice(at + MARKER.length).trim();
}

function normalize(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.replace(/\s+$/, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n"
  );
}

const rules = promptPart("common-rules.md");
mkdirSync(distDir, { recursive: true });

const problems: string[] = [];
for (const slug of SLUGS) {
  const prompt = promptPart(`${slug}.md`);
  // Garde-fous : chaque prompt doit traiter le bloc du déclencheur et écrire son journal.
  if (!prompt.includes("routine-fire-payload")) problems.push(`${slug} : le prompt ne mentionne pas routine-fire-payload`);
  if (!prompt.includes("agent_runs")) problems.push(`${slug} : le prompt ne mentionne pas agent_runs`);

  const text = normalize(`${rules.replaceAll("{{SLUG}}", slug)}\n\n${prompt}`);
  if (text.includes("{{")) problems.push(`${slug} : variable non remplacée`);

  const out = join(distDir, `${slug}.txt`);
  writeFileSync(out, text);
  console.log(`routines/dist/${slug}.txt  ${text.length.toLocaleString("fr-FR")} caractères`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
