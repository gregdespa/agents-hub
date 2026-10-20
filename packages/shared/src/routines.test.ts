import { test } from "node:test";
import assert from "node:assert/strict";
import { extractSessionUrl, fireRoutine, routineConfig } from "./routines.ts";

const env = {
  ROUTINE_URL_TEST: "https://example.test/fire",
  ROUTINE_TOKEN_TEST: "tok_123",
};

function fakeFetch(status: number, body: string, seen: { init?: RequestInit; url?: string } = {}) {
  return (async (url: string, init?: RequestInit) => {
    seen.url = url;
    seen.init = init;
    return new Response(body, { status });
  }) as typeof fetch;
}

test("routineConfig lit la paire URL/jeton du slug", () => {
  assert.deepEqual(routineConfig("test", env), { url: env.ROUTINE_URL_TEST, token: "tok_123" });
});

test("routineConfig refuse un slug invalide ou une paire manquante", () => {
  assert.throws(() => routineConfig("../x", env), /invalide/);
  assert.throws(() => routineConfig("jarvis", env), /ROUTINE_URL_JARVIS/);
});

test("fireRoutine envoie les en-têtes et le corps attendus", async () => {
  const seen: { init?: RequestInit; url?: string } = {};
  const body = JSON.stringify({ session_url: "https://claude.ai/code/session_abc" });
  const res = await fireRoutine("test", "bonjour", { env, fetchImpl: fakeFetch(200, body, seen) });

  assert.equal(seen.url, env.ROUTINE_URL_TEST);
  const headers = seen.init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer tok_123");
  assert.equal(headers["anthropic-beta"], "experimental-cc-routine-2026-04-01");
  assert.equal(headers["anthropic-version"], "2023-06-01");
  assert.deepEqual(JSON.parse(seen.init?.body as string), { text: "bonjour" });
  assert.deepEqual(res, {
    ok: true,
    status: 200,
    sessionUrl: "https://claude.ai/code/session_abc",
    raw: { session_url: "https://claude.ai/code/session_abc" },
  });
});

test("fireRoutine marque 429 et 5xx comme rejouables, pas 401", async () => {
  for (const [status, retryable] of [[429, true], [503, true], [401, false]] as const) {
    const res = await fireRoutine("test", "x", { env, fetchImpl: fakeFetch(status, "nope") });
    assert.equal(res.ok, false);
    assert.equal(!res.ok && res.retryable, retryable, `status ${status}`);
  }
});

test("fireRoutine traite une erreur réseau comme rejouable", async () => {
  const failing = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  const res = await fireRoutine("test", "x", { env, fetchImpl: failing });
  assert.equal(res.ok, false);
  assert.equal(!res.ok && res.retryable, true);
});

test("extractSessionUrl ignore les champs non URL", () => {
  assert.equal(extractSessionUrl({ url: "pas une url" }), null);
  assert.equal(extractSessionUrl("texte"), null);
  assert.equal(extractSessionUrl({ sessionUrl: "https://a.b/c" }), "https://a.b/c");
});
