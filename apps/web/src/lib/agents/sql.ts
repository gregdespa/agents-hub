import "server-only";
import postgres from "postgres";

// Outil « sql » des agents : connexion directe à Postgres avec le rôle restreint hapaxio_agent
// (migration 20261102000005). C'est la base qui fait respecter les droits : lecture large, écriture sur une
// liste blanche de tables et de colonnes, aucune suppression, statut des validations et publication
// automatique hors de portée. Une requête écrite par un agent manipulé ne peut donc pas en sortir.

const MAX_RESULT_CHARS = 24_000;
const MAX_ROWS = 200;

let client: postgres.Sql | null = null;

function agentDb(): postgres.Sql {
  const url = process.env.AGENT_DATABASE_URL;
  if (!url) throw new Error("AGENT_DATABASE_URL manquant");
  // Pooler Supabase en mode transaction : pas de requêtes préparées nommées.
  client ??= postgres(url, { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
  return client;
}

export function agentDbConfigured(): boolean {
  return Boolean(process.env.AGENT_DATABASE_URL);
}

type Result = postgres.RowList<postgres.Row[]>;

function jsonValue(_key: string, value: unknown) {
  return typeof value === "bigint" ? value.toString() : value;
}

// Mise en forme d'un résultat pour le modèle : commande, nombre de lignes, lignes en JSON (tronquées).
export function formatResult(result: { command?: string; count?: number | null } & unknown[]): string {
  const rows = Array.from(result);
  const head = `${result.command ?? "OK"} · ${result.count ?? rows.length} ligne(s)`;
  if (rows.length === 0) return head;
  const shown = rows.slice(0, MAX_ROWS);
  let body = JSON.stringify(shown, jsonValue);
  let note = rows.length > MAX_ROWS ? `\n(${rows.length - MAX_ROWS} lignes non affichées : ajoute un limit)` : "";
  if (body.length > MAX_RESULT_CHARS) {
    body = body.slice(0, MAX_RESULT_CHARS);
    note = "\n(résultat tronqué : sélectionne moins de colonnes ou de lignes)";
  }
  return `${head}\n${body}${note}`;
}

export async function runSql(query: string): Promise<{ ok: boolean; text: string }> {
  try {
    // Protocole simple (sans paramètres) : plusieurs instructions possibles dans une même chaîne.
    const out = (await agentDb().unsafe(query)) as unknown as Result | Result[];
    const results = Array.isArray(out[0]) && "command" in (out[0] as object) ? (out as Result[]) : [out as Result];
    return { ok: true, text: results.map(formatResult).join("\n\n") };
  } catch (err) {
    if (err instanceof postgres.PostgresError) {
      const hint = err.code === "42501" ? " (droit refusé au rôle des agents : table ou colonne non modifiable)" : "";
      return { ok: false, text: `Erreur SQL ${err.code} : ${err.message}${hint}` };
    }
    return { ok: false, text: `Erreur de connexion à la base : ${err instanceof Error ? err.message : String(err)}` };
  }
}
