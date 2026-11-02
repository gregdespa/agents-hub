import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, FireRequestRow } from "@hapaxio/shared/database";
import { DEFAULT_AGENT_MODEL, isAgentModel, isAgentSlug, type AgentSlug } from "@hapaxio/shared/constants";
import { formatDateTime, formatTime } from "@/lib/format";
import { fetchFile } from "./files";
import { addUsage, emptyUsage, type UsageTotals } from "./pricing";
import { AGENT_PROMPTS } from "./prompts.generated";
import { runSql } from "./sql";
import { FetchFileInput, SqlInput, toolsFor } from "./tools";

// Exécution d'un agent sur l'API Claude : boucle d'outils menée par le serveur, une ligne fire_requests par
// exécution (statut, consommation, réponse finale). Appelée par /api/run, dans after() (maxDuration 300 s).

type Admin = SupabaseClient<Database>;

const MAX_TURNS = 40;
const MAX_TOKENS = 16_000;
// Marge sous la limite de 300 s de la fonction pour enregistrer le résultat.
const DEADLINE_MS = 250_000;
const RESULT_MAX_CHARS = 2_000;
// Modèles avec repli automatique côté serveur en cas de refus des filtres de sécurité.
const FALLBACK_MODELS = new Set(["claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-1"]);

export type RunOutcome =
  | { status: "done"; usage: UsageTotals; turns: number; text: string }
  | { status: "failed"; usage: UsageTotals; turns: number; error: string }
  // Erreur passagère de l'API avant toute action de l'agent : la demande peut être rejouée telle quelle.
  | { status: "retry"; error: string };

let anthropic: Anthropic | null = null;
function client(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY manquant");
  anthropic ??= new Anthropic({ maxRetries: 3, timeout: 120_000 });
  return anthropic;
}

export function anthropicConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

// Message d'ouverture : la demande de Grégoire dans un bloc routine-fire-payload (règle commune n°2),
// ou une exécution planifiée sans bloc.
export function openingMessage(request: Pick<FireRequestRow, "kind" | "text" | "scheduled_for">, now = new Date()): string {
  const clock = `Date et heure à Paris : ${formatDateTime(now)}.`;
  if (request.kind === "scheduled") {
    const slot = request.scheduled_for ? ` (créneau de ${formatTime(request.scheduled_for)})` : "";
    return `${clock}\nExécution planifiée${slot} : aucune demande, déroule ta mission habituelle.`;
  }
  return `${clock}\n\n<routine-fire-payload>\n${request.text}\n</routine-fire-payload>`;
}

function errorText(err: unknown): string {
  if (err instanceof Anthropic.APIError) {
    const message = (err.error as { error?: { message?: string } } | undefined)?.error?.message ?? err.message;
    if (err.status === 401) return "Clé API Anthropic refusée (ANTHROPIC_API_KEY)";
    return `API Claude ${err.status ?? ""} : ${message}`.trim();
  }
  return err instanceof Error ? err.message : String(err);
}

function isTransient(err: unknown): boolean {
  if (err instanceof Anthropic.APIConnectionError) return true;
  return err instanceof Anthropic.APIError && (err.status === 429 || err.status === 529 || (err.status ?? 0) >= 500);
}

// Dépendances remplaçables dans les tests (client de l'API, outils).
export type RunDeps = {
  api?: { beta: { messages: { create: (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage> } } };
  sql?: typeof runSql;
  file?: typeof fetchFile;
  env?: Record<string, string | undefined>;
};

async function runClientTool(
  block: Anthropic.Beta.BetaToolUseBlock,
  deps: RunDeps,
): Promise<Anthropic.Beta.BetaToolResultBlockParam> {
  const result = (content: Anthropic.Beta.BetaToolResultBlockParam["content"], isError = false) => ({
    type: "tool_result" as const,
    tool_use_id: block.id,
    content,
    ...(isError ? { is_error: true } : {}),
  });
  if (block.name === "sql") {
    const input = SqlInput.safeParse(block.input);
    if (!input.success) return result("Entrée invalide : { query: string } attendu.", true);
    const out = await (deps.sql ?? runSql)(input.data.query);
    return result(out.text, !out.ok);
  }
  if (block.name === "fetch_file") {
    const input = FetchFileInput.safeParse(block.input);
    if (!input.success) return result("Entrée invalide : { url: string } attendu.", true);
    const out = await (deps.file ?? fetchFile)(input.data.url);
    return result(out.content, !out.ok);
  }
  return result(`Outil inconnu : ${block.name}`, true);
}

function finalText(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim()
    .slice(0, RESULT_MAX_CHARS);
}

export async function runAgent(
  slug: AgentSlug,
  model: string,
  request: Pick<FireRequestRow, "kind" | "text" | "scheduled_for">,
  deps: RunDeps = {},
): Promise<RunOutcome> {
  const startedAt = Date.now();
  let usage = emptyUsage();
  let turns = 0;
  const failed = (error: string): RunOutcome => ({ status: "failed", usage, turns, error });

  let api: NonNullable<RunDeps["api"]>;
  let requestTools: ReturnType<typeof toolsFor>;
  try {
    api = deps.api ?? client();
    requestTools = toolsFor(slug, model, deps.env);
  } catch (err) {
    return failed(errorText(err));
  }

  const betas: Anthropic.Beta.AnthropicBeta[] = [];
  if (requestTools.mcpServers.length > 0) betas.push("mcp-client-2025-11-20");
  if (FALLBACK_MODELS.has(model)) betas.push("server-side-fallback-2026-07-01");

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: openingMessage(request) }];

  while (true) {
    if (turns >= MAX_TURNS) return failed(`Arrêt après ${MAX_TURNS} échanges sans conclusion`);
    if (Date.now() - startedAt > DEADLINE_MS) return failed("Arrêt : durée maximale d'exécution atteinte");

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await api.beta.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        // Prompt de l'agent mis en cache : il est identique d'un échange et d'une exécution à l'autre.
        system: [{ type: "text", text: AGENT_PROMPTS[slug], cache_control: { type: "ephemeral" } }],
        tools: requestTools.tools,
        messages,
        // Cache automatique de la conversation : chaque échange relit le précédent au tarif du cache.
        cache_control: { type: "ephemeral" },
        output_config: { effort: "medium" },
        ...(requestTools.mcpServers.length > 0 ? { mcp_servers: requestTools.mcpServers } : {}),
        ...(FALLBACK_MODELS.has(model) ? { fallbacks: "default" as const } : {}),
        ...(betas.length > 0 ? { betas } : {}),
      });
    } catch (err) {
      if (turns === 0 && isTransient(err)) return { status: "retry", error: errorText(err) };
      return failed(errorText(err));
    }
    turns++;
    usage = addUsage(usage, model, message.usage);

    if (message.stop_reason === "refusal") {
      return failed("Le modèle a refusé de traiter la demande (filtres de sécurité)");
    }

    // Conversation en ajout seul : la réponse est renvoyée telle quelle (blocs de réflexion compris).
    messages.push({ role: "assistant", content: message.content });

    // Outils serveur (recherche web, MCP) interrompus : renvoyer la conversation pour qu'ils reprennent.
    if (message.stop_reason === "pause_turn") continue;

    const toolCalls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (toolCalls.length === 0) {
      if (message.stop_reason === "max_tokens") {
        messages.push({ role: "user", content: "Ta réponse a été coupée. Continue, plus brièvement." });
        continue;
      }
      return { status: "done", usage, turns, text: finalText(message) };
    }

    // Un appel coupé par max_tokens peut avoir une entrée tronquée : ne pas l'exécuter.
    const results: Anthropic.Beta.BetaToolResultBlockParam[] =
      message.stop_reason === "max_tokens"
        ? toolCalls.map((b) => ({
            type: "tool_result",
            tool_use_id: b.id,
            is_error: true,
            content: "Appel coupé (limite de longueur atteinte) : renvoie une requête plus courte.",
          }))
        : await Promise.all(toolCalls.map((b) => runClientTool(b, deps)));
    messages.push({ role: "user", content: results });
  }
}

// Exécute une demande déjà réservée (status = sent) et enregistre le résultat.
export async function executeFireRequest(admin: Admin, request: FireRequestRow): Promise<RunOutcome> {
  if (!isAgentSlug(request.agent_slug)) {
    const outcome: RunOutcome = { status: "failed", usage: emptyUsage(), turns: 0, error: "Agent inconnu" };
    await recordOutcome(admin, request, DEFAULT_AGENT_MODEL, outcome);
    return outcome;
  }
  const model = request.model && isAgentModel(request.model) ? request.model : DEFAULT_AGENT_MODEL;
  const startedAt = new Date().toISOString();

  let outcome: RunOutcome;
  try {
    outcome = await runAgent(request.agent_slug, model, request);
  } catch (err) {
    outcome = { status: "failed", usage: emptyUsage(), turns: 0, error: errorText(err) };
  }
  await recordOutcome(admin, request, model, outcome, startedAt);
  return outcome;
}

const RETRY_MINUTES = 10;

async function recordOutcome(admin: Admin, request: FireRequestRow, model: string, outcome: RunOutcome, startedAt?: string) {
  const now = new Date().toISOString();
  if (outcome.status === "retry") {
    await admin
      .from("fire_requests")
      .update({
        status: "pending",
        turns: null,
        last_error: outcome.error.slice(0, 500),
        next_attempt_at: new Date(Date.now() + RETRY_MINUTES * 60_000).toISOString(),
      })
      .eq("id", request.id);
    return;
  }

  const { usage, turns } = outcome;
  await admin
    .from("fire_requests")
    .update({
      status: outcome.status,
      model,
      finished_at: now,
      turns,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      cache_read_tokens: usage.cacheReadTokens,
      cache_write_tokens: usage.cacheWriteTokens,
      web_searches: usage.webSearches,
      cost_usd: Number(usage.costUsd.toFixed(5)),
      result_text: outcome.status === "done" ? outcome.text || null : null,
      last_error: outcome.status === "failed" ? outcome.error.slice(0, 500) : null,
    })
    .eq("id", request.id);

  if (outcome.status === "failed") {
    // L'agent n'a peut-être pas pu écrire son journal : le serveur le fait (règle commune n°9).
    await admin.from("agent_runs").insert({
      agent_slug: request.agent_slug,
      started_at: startedAt ?? now,
      finished_at: now,
      status: "error",
      summary: "Exécution interrompue côté serveur.",
      error: outcome.error.slice(0, 500),
    });
    await admin.from("notifications").insert({
      agent_slug: request.agent_slug,
      level: "important",
      title: `Agent ${request.agent_slug} : exécution en échec`,
      body: outcome.error.slice(0, 300),
      link: "/agents",
    });
  }
}
