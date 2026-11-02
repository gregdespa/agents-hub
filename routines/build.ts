// Génère apps/web/src/lib/agents/prompts.generated.ts : pour chaque agent, règles communes + mission,
// utilisé comme prompt système par le serveur (lib/agents/run.ts).
// Usage : node routines/build.ts   (Node 22, sans dépendance ; TypeScript exécuté par suppression des types)
// --check : vérifie que le fichier généré est à jour (sans l'écrire).

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SLUGS = ["jarvis", "veille", "leads", "stage", "social", "nutrition", "sport", "livres"] as const;
const MARKER = "<!-- prompt -->";

const here = dirname(fileURLToPath(import.meta.url));
const outFile = join(here, "..", "apps", "web", "src", "lib", "agents", "prompts.generated.ts");
const checkOnly = process.argv.includes("--check");

// Tout ce qui suit le marqueur est le texte du prompt ; ce qui précède (configuration) reste dans le dépôt.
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

const problems: string[] = [];
const prompts: Record<string, string> = {};
for (const slug of SLUGS) {
  const prompt = promptPart(`${slug}.md`);
  // Garde-fous : chaque prompt doit traiter le bloc du déclencheur et écrire son journal.
  if (!prompt.includes("routine-fire-payload")) problems.push(`${slug} : le prompt ne mentionne pas routine-fire-payload`);
  if (!prompt.includes("agent_runs")) problems.push(`${slug} : le prompt ne mentionne pas agent_runs`);

  const text = normalize(`${rules.replaceAll("{{SLUG}}", slug)}\n\n${prompt}`);
  if (text.includes("{{")) problems.push(`${slug} : variable non remplacée`);

  prompts[slug] = text;
  console.log(`${slug.padEnd(10)} ${text.length.toLocaleString("fr-FR")} caractères`);
}

const source =
  "// Fichier généré par `node routines/build.ts` à partir de routines/*.md : ne pas modifier à la main.\n\n" +
  'import type { AgentSlug } from "@hapaxio/shared/constants";\n\n' +
  "export const AGENT_PROMPTS: Record<AgentSlug, string> = {\n" +
  SLUGS.map((slug) => `  ${slug}: ${JSON.stringify(prompts[slug])},\n`).join("") +
  "};\n";

if (checkOnly) {
  let current = "";
  try {
    current = readFileSync(outFile, "utf8");
  } catch {
    // absent : signalé ci-dessous
  }
  if (current !== source) problems.push("prompts.generated.ts n'est pas à jour : lancer node routines/build.ts");
} else {
  writeFileSync(outFile, source);
  console.log("-> apps/web/src/lib/agents/prompts.generated.ts");
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
