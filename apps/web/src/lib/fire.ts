import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, FireRequestRow } from "@hapaxio/shared/database";
import { isAgentSlug } from "@hapaxio/shared/constants";
import { fireRoutine } from "@hapaxio/shared/routines";

type Client = SupabaseClient<Database>;

// Limite de l'API des routines : 30 déclenchements par heure et par routine (spec, règle 8).
export const MAX_FIRES_PER_HOUR = 30;
const RETRY_DELAYS_MIN = [5, 15, 60, 180];
const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;
// La demande est réservée dès sa création : la route cron ne la renvoie pas pendant l'appel en cours.
const CLAIM_MINUTES = 5;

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

// Enregistre la demande dans fire_requests puis déclenche la routine.
// Si l'API refuse (limite, erreur), la demande reste « pending » et la route cron la rejoue.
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

  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await supabase
    .from("fire_requests")
    .select("id", { count: "exact", head: true })
    .eq("agent_slug", slug)
    .eq("status", "sent")
    .gte("sent_at", hourAgo);

  const { data: request, error } = await supabase
    .from("fire_requests")
    .insert({ agent_slug: slug, text, next_attempt_at: new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString() })
    .select("*")
    .single();
  if (error || !request) return { status: "refused", reason: error?.message ?? "Insertion impossible" };

  if ((count ?? 0) >= MAX_FIRES_PER_HOUR) {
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

// Envoie (ou renvoie) une demande existante. Utilisé aussi par la route cron de réessai.
export async function sendFireRequest(supabase: Client, request: FireRequestRow): Promise<FireOutcome> {
  const attempts = request.attempts + 1;
  let result;
  try {
    result = await fireRoutine(request.agent_slug, request.text);
  } catch (err) {
    // Configuration manquante (URL ou jeton absents) : inutile de réessayer.
    const message = err instanceof Error ? err.message : String(err);
    const { data } = await supabase
      .from("fire_requests")
      .update({ status: "failed", attempts, last_error: message })
      .eq("id", request.id)
      .select("*")
      .single();
    return { status: "failed", request: data ?? request, reason: message };
  }

  if (result.ok) {
    const { data } = await supabase
      .from("fire_requests")
      .update({ status: "sent", attempts, sent_at: new Date().toISOString(), session_url: result.sessionUrl, last_error: null })
      .eq("id", request.id)
      .select("*")
      .single();
    return { status: "sent", request: data ?? request };
  }

  const giveUp = !result.retryable || attempts >= MAX_ATTEMPTS;
  const delay = RETRY_DELAYS_MIN[Math.min(attempts - 1, RETRY_DELAYS_MIN.length - 1)];
  const { data } = await supabase
    .from("fire_requests")
    .update({
      status: giveUp ? "failed" : "pending",
      attempts,
      last_error: `HTTP ${result.status} : ${result.error}`.slice(0, 500),
      next_attempt_at: new Date(Date.now() + delay * 60_000).toISOString(),
    })
    .eq("id", request.id)
    .select("*")
    .single();
  return giveUp
    ? { status: "failed", request: data ?? request, reason: `Échec définitif (HTTP ${result.status})` }
    : { status: "pending", request: data ?? request, reason: `Réessai dans ${delay} min` };
}
