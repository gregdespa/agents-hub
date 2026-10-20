// Seul module qui parle à l'API des routines Claude Code (en préversion).
// Server-only : lit les jetons dans l'environnement, ne doit jamais être importé côté navigateur.

const ROUTINE_BETA = "experimental-cc-routine-2026-04-01";
const ANTHROPIC_VERSION = "2023-06-01";
const SLUG_RE = /^[a-z][a-z0-9_]*$/;
// Au-delà, l'appel est abandonné et traité comme une erreur réseau (rejouable).
const TIMEOUT_MS = 20_000;

export type FireResult =
  | { ok: true; status: number; sessionUrl: string | null; raw: unknown }
  | { ok: false; status: number; retryable: boolean; error: string };

type Env = Record<string, string | undefined>;

export function routineConfig(slug: string, env: Env = process.env) {
  if (!SLUG_RE.test(slug)) throw new Error(`Slug d'agent invalide : ${slug}`);
  const key = slug.toUpperCase();
  const url = env[`ROUTINE_URL_${key}`];
  const token = env[`ROUTINE_TOKEN_${key}`];
  if (!url || !token) {
    throw new Error(`ROUTINE_URL_${key} ou ROUTINE_TOKEN_${key} manquant`);
  }
  return { url, token };
}

// Le format exact de la réponse n'est pas documenté de façon stable :
// on cherche le premier champ qui ressemble à l'adresse de la session.
export function extractSessionUrl(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  for (const key of ["session_url", "sessionUrl", "url"]) {
    const value = record[key];
    if (typeof value === "string" && value.startsWith("https://")) return value;
  }
  return null;
}

export async function fireRoutine(
  slug: string,
  text: string,
  { env = process.env, fetchImpl = fetch }: { env?: Env; fetchImpl?: typeof fetch } = {},
): Promise<FireResult> {
  const { url, token } = routineConfig(slug, env);

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "anthropic-beta": ROUTINE_BETA,
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, status: 0, retryable: true, error: String(err) };
  }

  const bodyText = await res.text();
  let body: unknown = bodyText;
  try {
    body = JSON.parse(bodyText);
  } catch {
    // corps non JSON : on le garde tel quel
  }

  if (!res.ok) {
    // 429 (limite) et 5xx : la demande passe « en attente » et sera rejouée.
    const retryable = res.status === 429 || res.status >= 500;
    return { ok: false, status: res.status, retryable, error: bodyText.slice(0, 500) };
  }
  return { ok: true, status: res.status, sessionUrl: extractSessionUrl(body), raw: body };
}
