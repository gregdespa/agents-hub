import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { allowedFileUrl } from "./files";
import { addUsage, emptyUsage, formatUsd, responseCost } from "./pricing";
import { openingMessage, runAgent, type RunDeps } from "./run";
import { dueSlots } from "./schedule";
import { formatResult } from "./sql";
import { mcpServersFor, toolsFor } from "./tools";

// ---------------------------------------------------------------------------
// Tarifs
// ---------------------------------------------------------------------------

describe("pricing", () => {
  it("compte entrée, sortie, cache et recherches web", () => {
    const cost = responseCost("claude-sonnet-5-5", {
      input_tokens: 1_000_000,
      output_tokens: 100_000,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 0,
      server_tool_use: { web_search_requests: 3 },
    });
    // 2 $ + 1 $ + 0,20 $ + 3 × 0,01 $
    expect(cost).toBeCloseTo(3.23, 5);
  });

  it("Haiku : tarif majoré au-delà de 100 000 jetons d'entrée dans la requête", () => {
    const short = responseCost("claude-haiku-5-5", { input_tokens: 50_000, output_tokens: 1_000 });
    expect(short).toBeCloseTo((50_000 * 0.1 + 1_000 * 0.5) / 1e6, 9);
    const long = responseCost("claude-haiku-5-5", { input_tokens: 150_000, output_tokens: 1_000 });
    expect(long).toBeCloseTo((150_000 * 0.5 + 1_000 * 2.5) / 1e6, 9);
  });

  it("additionne l'usage de plusieurs réponses", () => {
    let totals = emptyUsage();
    totals = addUsage(totals, "claude-haiku-5-5", { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 });
    totals = addUsage(totals, "claude-haiku-5-5", { input_tokens: 20, output_tokens: 5, cache_creation_input_tokens: 40 });
    expect(totals).toMatchObject({ inputTokens: 30, outputTokens: 10, cacheReadTokens: 100, cacheWriteTokens: 40 });
    expect(totals.costUsd).toBeGreaterThan(0);
  });

  it("formatUsd", () => {
    expect(formatUsd(null)).toBe("—");
    expect(formatUsd(0.004)).toBe("< 0,01 $");
    expect(formatUsd(12.5)).toBe("12,50 $");
  });
});

// ---------------------------------------------------------------------------
// Horaires
// ---------------------------------------------------------------------------

describe("dueSlots", () => {
  const jarvis = { slug: "jarvis", enabled: true, schedule_cron: ["30 7 * * *", "30 21 * * *"] };

  it("rend le créneau de 07:30 (Paris) passé depuis moins de 30 minutes", () => {
    // 07:40 à Paris le 2 novembre 2026 (UTC+1).
    const due = dueSlots([jarvis], new Date("2026-11-02T06:40:00Z"));
    expect(due).toHaveLength(1);
    expect(due[0].slot.toISOString()).toBe("2026-11-02T06:30:00.000Z");
  });

  it("ignore un créneau trop ancien et les agents désactivés", () => {
    expect(dueSlots([jarvis], new Date("2026-11-02T07:30:00Z"))).toHaveLength(0);
    expect(dueSlots([{ ...jarvis, enabled: false }], new Date("2026-11-02T06:40:00Z"))).toHaveLength(0);
  });

  it("ignore un cron illisible", () => {
    expect(dueSlots([{ slug: "x", enabled: true, schedule_cron: ["pas un cron"] }], new Date())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

describe("toolsFor", () => {
  const names = (slug: Parameters<typeof toolsFor>[0], model = "claude-haiku-5-5", env = {}) =>
    toolsFor(slug, model, env).tools.map((t) => ("name" in t ? `${t.name}:${"type" in t ? t.type : "custom"}` : t.type));

  it("donne à chaque agent ses seuls outils", () => {
    expect(names("sport")).toEqual(["sql:custom"]);
    expect(names("nutrition")).toEqual(["sql:custom", "fetch_file:custom"]);
    expect(names("veille")).toEqual([
      "sql:custom",
      "web_search:web_search_20250305",
      "web_fetch:web_fetch_20250910",
    ]);
  });

  it("utilise la recherche web à filtrage dynamique hors Haiku", () => {
    expect(names("stage", "claude-sonnet-5-5")).toContain("web_search:web_search_20260209");
  });

  it("ajoute les serveurs MCP déclarés, avec liste blanche d'outils", () => {
    const env = {
      MCP_SERVERS_JARVIS: JSON.stringify([
        { name: "gmail", url: "https://mcp.example/gmail", token: "t", tools: ["GMAIL_FETCH_EMAILS"] },
      ]),
    };
    const { tools, mcpServers } = toolsFor("jarvis", "claude-haiku-5-5", env);
    expect(mcpServers).toEqual([{ type: "url", name: "gmail", url: "https://mcp.example/gmail", authorization_token: "t" }]);
    expect(tools[1]).toEqual({
      type: "mcp_toolset",
      mcp_server_name: "gmail",
      default_config: { enabled: false },
      configs: { GMAIL_FETCH_EMAILS: { enabled: true } },
    });
  });

  it("refuse une configuration MCP illisible ou non https", () => {
    expect(() => mcpServersFor("jarvis", { MCP_SERVERS_JARVIS: "{" })).toThrow(/JSON invalide/);
    expect(() =>
      mcpServersFor("jarvis", { MCP_SERVERS_JARVIS: JSON.stringify([{ name: "x", url: "http://a.b" }]) }),
    ).toThrow(/https/);
  });
});

describe("allowedFileUrl", () => {
  it("n'accepte que les fichiers Cloudinary du compte hapaxio", () => {
    expect(allowedFileUrl("https://res.cloudinary.com/hapax/image/authenticated/s--x--/v1/a.jpg", "hapax")).toBe(true);
    expect(allowedFileUrl("https://res.cloudinary.com/autre/image/upload/a.jpg", "hapax")).toBe(false);
    expect(allowedFileUrl("http://res.cloudinary.com/hapax/a.jpg", "hapax")).toBe(false);
    expect(allowedFileUrl("https://evil.test/hapax/a.jpg", "hapax")).toBe(false);
    expect(allowedFileUrl("https://res.cloudinary.com/hapax/a.jpg", undefined)).toBe(false);
  });
});

describe("formatResult", () => {
  it("résume la commande et sérialise les bigint", () => {
    const rows = Object.assign([{ n: BigInt(3) }], { command: "SELECT", count: 1 });
    expect(formatResult(rows)).toBe('SELECT · 1 ligne(s)\n[{"n":"3"}]');
    expect(formatResult(Object.assign([], { command: "INSERT", count: 0 }))).toBe("INSERT · 0 ligne(s)");
  });
});

// ---------------------------------------------------------------------------
// Boucle d'agent (API simulée)
// ---------------------------------------------------------------------------

function message(
  content: Anthropic.Beta.BetaContentBlock[],
  stop_reason: Anthropic.Beta.BetaMessage["stop_reason"],
): Anthropic.Beta.BetaMessage {
  return {
    id: "msg",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 200 },
  } as unknown as Anthropic.Beta.BetaMessage;
}

const toolUse = (id: string, name: string, input: unknown) =>
  ({ type: "tool_use", id, name, input }) as unknown as Anthropic.Beta.BetaContentBlock;
const text = (t: string) => ({ type: "text", text: t, citations: null }) as unknown as Anthropic.Beta.BetaContentBlock;

function fakeApi(replies: Anthropic.Beta.BetaMessage[]) {
  const calls: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  const create = vi.fn(async (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => {
    calls.push(structuredClone(params));
    const reply = replies.shift();
    if (!reply) throw new Error("plus de réponse prévue");
    return reply;
  });
  return { api: { beta: { messages: { create } } }, calls } satisfies { api: RunDeps["api"]; calls: unknown[] };
}

const manual = { kind: "manual" as const, text: "Prépare le briefing", scheduled_for: null };

describe("runAgent", () => {
  it("exécute les appels sql et rend la réponse finale avec la consommation", async () => {
    const { api, calls } = fakeApi([
      message([toolUse("t1", "sql", { query: "select 1" })], "tool_use"),
      message([text("Briefing écrit.")], "end_turn"),
    ]);
    const sql = vi.fn(async () => ({ ok: true, text: "SELECT · 1 ligne(s)" }));

    const outcome = await runAgent("jarvis", "claude-haiku-5-5", manual, { api, sql, env: {} });

    expect(outcome).toMatchObject({ status: "done", turns: 2, text: "Briefing écrit." });
    expect(sql).toHaveBeenCalledWith("select 1");
    expect(calls[0].model).toBe("claude-haiku-5-5");
    expect(calls[0].output_config).toEqual({ effort: "medium" });
    expect(calls[0].betas).toBeUndefined();
    expect(calls[0].messages[0].content).toContain("<routine-fire-payload>\nPrépare le briefing\n</routine-fire-payload>");
    // Le résultat de l'outil est renvoyé au tour suivant, après la réponse de l'assistant.
    expect(calls[1].messages).toHaveLength(3);
    expect(calls[1].messages[2].content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: "SELECT · 1 ligne(s)" },
    ]);
    if (outcome.status !== "done") throw new Error("attendu : done");
    expect(outcome.usage.inputTokens).toBe(2000);
    expect(outcome.usage.costUsd).toBeGreaterThan(0);
  });

  it("signale une erreur SQL au modèle sans arrêter l'exécution", async () => {
    const { api, calls } = fakeApi([
      message([toolUse("t1", "sql", { query: "delete from public.tasks" })], "tool_use"),
      message([text("Suppression refusée, rien fait.")], "end_turn"),
    ]);
    const sql = vi.fn(async () => ({ ok: false, text: "Erreur SQL 42501 : permission denied" }));

    const outcome = await runAgent("jarvis", "claude-haiku-5-5", manual, { api, sql, env: {} });

    expect(outcome.status).toBe("done");
    expect(calls[1].messages[2].content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: "Erreur SQL 42501 : permission denied", is_error: true },
    ]);
  });

  it("reprend un tour interrompu (pause_turn) sans ajouter de message", async () => {
    const { api, calls } = fakeApi([message([text("…")], "pause_turn"), message([text("Fini.")], "end_turn")]);
    const outcome = await runAgent("veille", "claude-haiku-5-5", manual, { api, env: {} });
    expect(outcome.status).toBe("done");
    expect(calls[1].messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("active le repli serveur pour Sonnet, Opus et Fable", async () => {
    const { api, calls } = fakeApi([message([text("ok")], "end_turn")]);
    await runAgent("sport", "claude-opus-5-5", manual, { api, env: {} });
    expect(calls[0].betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect((calls[0] as { fallbacks?: unknown }).fallbacks).toBe("default");
  });

  it("échoue proprement sur un refus du modèle", async () => {
    const { api } = fakeApi([message([], "refusal")]);
    const outcome = await runAgent("sport", "claude-haiku-5-5", manual, { api, env: {} });
    expect(outcome).toMatchObject({ status: "failed", turns: 1 });
  });

  it("refuse un outil inconnu", async () => {
    const { api, calls } = fakeApi([
      message([toolUse("t1", "bash", { cmd: "ls" })], "tool_use"),
      message([text("ok")], "end_turn"),
    ]);
    await runAgent("sport", "claude-haiku-5-5", manual, { api, env: {} });
    expect(calls[1].messages[2].content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: "Outil inconnu : bash", is_error: true },
    ]);
  });
});

describe("openingMessage", () => {
  it("exécution planifiée : pas de bloc routine-fire-payload", () => {
    const msg = openingMessage(
      { kind: "scheduled", text: "Exécution planifiée", scheduled_for: "2026-11-02T06:30:00Z" },
      new Date("2026-11-02T06:31:00Z"),
    );
    expect(msg).not.toContain("routine-fire-payload");
    expect(msg).toContain("Exécution planifiée (créneau de 07:30)");
  });
});
