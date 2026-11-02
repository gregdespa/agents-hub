import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, FireRequestRow } from "@hapaxio/shared/database";
import { DEFAULT_AGENT_MODEL, DEFAULT_MONTHLY_BUDGET_USD, isAgentSlug } from "@hapaxio/shared/constants";
import { anthropicConfigured } from "@/lib/agents/run";
import { agentDbConfigured } from "@/lib/agents/sql";
import { formatUsd } from "@/lib/agents/pricing";

type Client = SupabaseClient<Database>;

// Garde-fou contre les boucles (et la facture) : 30 exécutions par heure et par agent au plus.
export const MAX_FIRES_PER_HOUR = 30;
const RETRY_DELAYS_MIN = [5, 15, 60, 180];
const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;
// La demande est réservée dès sa création : la route cron ne la renvoie pas pendant l'appel en cours.
const CLAIM_MINUTES = 5;
// Une exécution en cours depuis plus longtemps a été interrompue (la fonction dure 300 s au plus).
export const STALE_RUN_MINUTES = 15;
const DISPATCH_TIMEOUT_MS = 15_000;

export type FireOutcome =
  | { status: "sent"; request: FireRequestRow }
  | { status: "pending"; request: FireRequestRow; reason: string }
  | { status: "coalesced"; request: FireRequestRow }
  | { status: "failed"; request: FireRequestRow; reason: string }
  | { status: "refused"; reason: string };

type Options = {
  // Regroupe les demandes rapprochées : si une demande pour cet agent existe depuis moins de N secondes,
  // on ne redéclenche pas (ex. plusieurs photos de repas envoyées dans la même minute).
  coalesceSeconds?: number;
};

// Début du mois en cours à Paris, en ISO UTC (pour le budget mensuel).
export function monthStartParis(now = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const firstDayUtc = new Date(`${parts.year}-${parts.month}-01T00:00:00Z`);
  // Décalage de Paris ce jour-là (+1 ou +2) : minuit à Paris = minuit UTC moins le décalage.
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Paris", timeZoneName: "shortOffset" })
    .formatToParts(firstDayUtc)
    .find((p) => p.type === "timeZoneName")
    ?.value.match(/GMT([+-]\d+)/)?.[1];
  return new Date(firstDayUtc.getTime() - Number(offset ?? 1) * 3600_000).toISOString();
}

export async function monthlySpend(supabase: Client, now = new Date()): Promise<number> {
  const { data } = await supabase
    .from("fire_requests")
    .select("cost_usd")
    .gte("created_at", monthStartParis(now))
    .not("cost_usd", "is", null);
  return (data ?? []).reduce((sum, row) => sum + Number(row.cost_usd ?? 0), 0);
}

export async function monthlyBudget(supabase: Client): Promise<number> {
  const { data } = await supabase.from("settings").select("value").eq("key", "llm_budget").maybeSingle();
  const value = (data?.value as { monthly_usd?: unknown } | null)?.monthly_usd;
  return typeof value === "number" && value >= 0 ? value : DEFAULT_MONTHLY_BUDGET_USD;
}

// Configuration serveur manquante : inutile de réessayer.
export function missingConfig(): string | null {
  if (!anthropicConfigured()) return "ANTHROPIC_API_KEY manquant sur le serveur";
  if (!agentDbConfigured()) return "AGENT_DATABASE_URL manquant sur le serveur";
  if (!process.env.CRON_SECRET) return "CRON_SECRET manquant sur le serveur";
  if (!process.env.NEXT_PUBLIC_SITE_URL) return "NEXT_PUBLIC_SITE_URL manquant sur le serveur";
  return null;
}

export async function sentLastHour(supabase: Client, slug: string): Promise<number> {
  const { count } = await supabase
    .from("fire_requests")
    .select("id", { count: "exact", head: true })
    .eq("agent_slug", slug)
    .in("status", ["sent", "done"])
    .gte("sent_at", new Date(Date.now() - 3600_000).toISOString());
  return count ?? 0;
}

// Enregistre la demande dans fire_requests puis lance l'exécution de l'agent.
// Si le lancement échoue (erreur passagère), la demande reste « pending » et la route cron la rejoue.
export async function requestFire(supabase: Client, slug: string, text: string, opts: Options = {}): Promise<FireOutcome> {
  if (!isAgentSlug(slug)) return { status: "refused", reason: "Agent inconnu" };

  const { data: agent } = await supabase.from("agents").select("enabled").eq("slug", slug).maybeSingle();
  if (agent && !agent.enabled) return { status: "refused", reason: "Agent désactivé" };

  if (opts.coalesceSeconds) {
    const since = new Date(Date.now() - opts.coalesceSeconds * 1000).toISOString();
    const { data: recent } = await supabase
      .from("fire_requests")
      .select("*")
      .eq("agent_slug", slug)
      .in("status", ["pending", "sent"])
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (recent) return { status: "coalesced", request: recent };
  }

  const count = await sentLastHour(supabase, slug);

  const { data: request, error } = await supabase
    .from("fire_requests")
    .insert({ agent_slug: slug, text, next_attempt_at: new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString() })
    .select("*")
    .single();
  if (error || !request) return { status: "refused", reason: error?.message ?? "Insertion impossible" };

  if (count >= MAX_FIRES_PER_HOUR) {
    const next = new Date(Date.now() + 60 * 60_000).toISOString();
    const { data: updated } = await supabase
      .from("fire_requests")
      .update({ next_attempt_at: next, last_error: "Limite horaire atteinte" })
      .eq("id", request.id)
      .select("*")
      .single();
    return { status: "pending", request: updated ?? request, reason: "Limite horaire atteinte, réessai plus tard" };
  }

  return sendFireRequest(supabase, request);
}

async function markFailed(supabase: Client, request: FireRequestRow, attempts: number, reason: string): Promise<FireOutcome> {
  const { data } = await supabase
    .from("fire_requests")
    .update({ status: "failed", attempts, last_error: reason.slice(0, 500) })
    .eq("id", request.id)
    .select("*")
    .single();
  return { status: "failed", request: data ?? request, reason };
}

const BUDGET_TITLE = "Budget de l'API atteint : agents à l'arrêt";

// Plus aucun agent ne tourne (Jarvis compris) : une alerte poussée sur Telegram, une fois par jour au plus.
async function notifyBudgetReached(supabase: Client, reason: string) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("title", BUDGET_TITLE)
    .gte("created_at", since);
  if (count) return;
  await supabase
    .from("notifications")
    .insert({ agent_slug: null, level: "important", push: true, title: BUDGET_TITLE, body: reason, link: "/settings" });
}

// Lance (ou relance) une demande existante : contrôle du budget, passage en « sent », puis appel de
// /api/run qui exécute l'agent en arrière-plan. Utilisé aussi par la route cron (rejeu, horaires).
export async function sendFireRequest(
  supabase: Client,
  request: FireRequestRow,
  fetchImpl: typeof fetch = fetch,
): Promise<FireOutcome> {
  const attempts = request.attempts + 1;

  const config = missingConfig();
  if (config) return markFailed(supabase, request, attempts, config);

  const [spent, budget] = await Promise.all([monthlySpend(supabase), monthlyBudget(supabase)]);
  if (spent >= budget) {
    const reason = `Budget mensuel atteint (${formatUsd(spent)} sur ${formatUsd(budget)}) : à relever dans /settings`;
    await notifyBudgetReached(supabase, reason);
    return markFailed(supabase, request, attempts, reason);
  }

  const { data: agent } = await supabase.from("agents").select("model").eq("slug", request.agent_slug).maybeSingle();
  const { data: claimed } = await supabase
    .from("fire_requests")
    .update({
      status: "sent",
      attempts,
      sent_at: new Date().toISOString(),
      model: agent?.model ?? DEFAULT_AGENT_MODEL,
      turns: null,
      last_error: null,
    })
    .eq("id", request.id)
    .select("*")
    .single();
  const current = claimed ?? request;

  const site = process.env.NEXT_PUBLIC_SITE_URL!.replace(/\/+$/, "");
  let failure: string;
  try {
    const res = await fetchImpl(`${site}/api/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ id: request.id }),
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
    // 409 : la demande est déjà en cours d'exécution.
    if (res.ok || res.status === 409) return { status: "sent", request: current };
    failure = `Lancement refusé (HTTP ${res.status}) : ${(await res.text()).slice(0, 300)}`;
  } catch (err) {
    failure = `Lancement impossible : ${err instanceof Error ? err.message : String(err)}`;
  }

  if (attempts >= MAX_ATTEMPTS) return markFailed(supabase, current, attempts, failure);
  const delay = RETRY_DELAYS_MIN[Math.min(attempts - 1, RETRY_DELAYS_MIN.length - 1)];
  const { data } = await supabase
    .from("fire_requests")
    .update({
      status: "pending",
      last_error: failure.slice(0, 500),
      next_attempt_at: new Date(Date.now() + delay * 60_000).toISOString(),
    })
    .eq("id", request.id)
    .select("*")
    .single();
  return { status: "pending", request: data ?? current, reason: `Réessai dans ${delay} min` };
}
