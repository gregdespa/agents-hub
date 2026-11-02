import { NextResponse, type NextRequest } from "next/server";
import type { FireRequestRow } from "@hapaxio/shared/database";
import { TIMEZONE } from "@hapaxio/shared/constants";
import { dueSlots } from "@/lib/agents/schedule";
import {
  MAX_FIRES_PER_HOUR,
  STALE_RUN_MINUTES,
  requestFire,
  sendFireRequest,
  sentLastHour,
  type FireOutcome,
} from "@/lib/fire";
import { bearerMatches } from "@/lib/secrets";
import { createAdminClient } from "@/lib/supabase/admin";

// Tâche planifiée, toutes les 5 minutes par pg_cron dans Supabase (migration 20261102000005, activée depuis
// /agents) ; Vercel Cron l'appelle aussi une fois par jour en secours (vercel.json) :
//  (0) lance les agents dont un horaire (agents.schedule_cron) vient de passer ;
//  (a) rejoue les déclenchements en attente dont l'heure de réessai est passée, et clôt les exécutions
//      interrompues (fonction arrêtée avant la fin) ;
//  (b) filet de sécurité nutrition : relance l'analyse si des photos attendent depuis plus de 10 minutes ;
//  (c) publication LinkedIn opt-in : déclenche l'agent social si un post approuvé avec auto_publish est dû ;
//  (d) une fois par jour (créneau 03:00-03:09 heure de Paris, ou ?daily=1), purge les leads perdus depuis 12 mois.
// Les deux envoient `Authorization: Bearer <CRON_SECRET>`.

const REPLAY_BATCH = 20;
const CLAIM_MINUTES = 5;
const NUTRITION_STALE_MINUTES = 10;
// Au-delà, une photo restée en attente n'est plus relancée automatiquement (évite une boucle sans fin
// si l'image est illisible) : elle reste visible dans /health et l'agent nutrition l'a signalée.
const NUTRITION_MAX_AGE_HOURS = 48;
// Déclenchements nutrition au plus depuis le plus ancien repas en attente (envoi initial compris).
const NUTRITION_MAX_RELAUNCHES = 3;
const NUTRITION_TEXT =
  "Relance automatique : des photos de repas attendent une analyse depuis plus de 10 minutes. " +
  "Analyse les repas en statut pending_analysis.";

const SOCIAL_RECENT_MINUTES = 30;
const SOCIAL_PUBLISH_TEXT =
  "Publication programmée : publie les posts approuvés dont auto_publish = true et scheduled_for est passé.";

type Admin = ReturnType<typeof createAdminClient>;


function minutesFromNow(minutes: number) {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function parisClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? NaN);
  return { hour: get("hour"), minute: get("minute") };
}

// (0) Horaires des agents : une demande « scheduled » par créneau, dédoublonnée par la base.
async function runSchedules(supabase: Admin, now = new Date()) {
  const summary = { due: 0, sent: 0, skipped: 0, failed: 0 };
  const { data: agents, error } = await supabase.from("agents").select("slug, enabled, schedule_cron");
  if (error) throw new Error(`lecture agents : ${error.message}`);

  for (const { slug, slot } of dueSlots(agents, now)) {
    summary.due++;
    const { data: request, error: insertError } = await supabase
      .from("fire_requests")
      .insert({
        agent_slug: slug,
        kind: "scheduled",
        scheduled_for: slot.toISOString(),
        text: "Exécution planifiée",
        next_attempt_at: minutesFromNow(CLAIM_MINUTES),
      })
      .select("*")
      .single();
    // 23505 : ce créneau est déjà parti lors d'un passage précédent.
    if (insertError?.code === "23505") {
      summary.skipped++;
      continue;
    }
    if (insertError || !request) throw new Error(`fire_requests : ${insertError?.message ?? "insertion impossible"}`);
    const outcome = await sendFireRequest(supabase, request);
    if (outcome.status === "sent") summary.sent++;
    else if (outcome.status === "failed") summary.failed++;
  }
  return summary;
}

// Exécutions restées « sent » trop longtemps : la fonction a été arrêtée avant d'enregistrer le résultat.
async function reapStaleRuns(supabase: Admin) {
  const { data, error } = await supabase
    .from("fire_requests")
    .update({ status: "failed", last_error: "Exécution interrompue (délai dépassé)", finished_at: new Date().toISOString() })
    .eq("status", "sent")
    .lt("sent_at", new Date(Date.now() - STALE_RUN_MINUTES * 60_000).toISOString())
    .select("id");
  if (error) throw new Error(`fire_requests : ${error.message}`);
  return data.length;
}

// (a) Rejeu des demandes en attente.
async function replayPending(supabase: Admin) {
  const summary = { due: 0, sent: 0, pending: 0, failed: 0, postponed: 0, skipped: 0 };
  const now = new Date().toISOString();

  const { data: due, error } = await supabase
    .from("fire_requests")
    .select("*")
    .eq("status", "pending")
    .lte("next_attempt_at", now)
    .order("next_attempt_at", { ascending: true })
    .limit(REPLAY_BATCH);
  if (error) throw new Error(`lecture fire_requests : ${error.message}`);
  summary.due = due.length;
  if (due.length === 0) return summary;

  const { data: agents } = await supabase.from("agents").select("slug, enabled");
  const enabled = new Map((agents ?? []).map((a) => [a.slug, a.enabled]));
  const sentCounts = new Map<string, number>();

  for (const row of due) {
    // Réservation optimiste : si un autre passage du cron a déjà pris la demande, on la laisse.
    const { data: claimed } = await supabase
      .from("fire_requests")
      .update({ next_attempt_at: minutesFromNow(CLAIM_MINUTES) })
      .eq("id", row.id)
      .eq("status", "pending")
      .eq("next_attempt_at", row.next_attempt_at)
      .select("*")
      .maybeSingle();
    if (!claimed) {
      summary.skipped++;
      continue;
    }

    if (enabled.get(claimed.agent_slug) === false) {
      await supabase
        .from("fire_requests")
        .update({ status: "failed", last_error: "Agent désactivé" })
        .eq("id", claimed.id);
      summary.failed++;
      continue;
    }

    if (!sentCounts.has(claimed.agent_slug)) {
      sentCounts.set(claimed.agent_slug, await sentLastHour(supabase, claimed.agent_slug));
    }
    if ((sentCounts.get(claimed.agent_slug) ?? 0) >= MAX_FIRES_PER_HOUR) {
      await supabase
        .from("fire_requests")
        .update({ next_attempt_at: minutesFromNow(60), last_error: "Limite horaire atteinte" })
        .eq("id", claimed.id);
      summary.postponed++;
      continue;
    }

    const outcome = await sendFireRequest(supabase, claimed as FireRequestRow);
    if (outcome.status === "sent") {
      summary.sent++;
      sentCounts.set(claimed.agent_slug, (sentCounts.get(claimed.agent_slug) ?? 0) + 1);
    } else if (outcome.status === "pending") {
      summary.pending++;
    } else {
      summary.failed++;
    }
  }
  return summary;
}

// (b) Filet de sécurité nutrition.
async function nutritionSafetyNet(supabase: Admin): Promise<{ stalePending: boolean; outcome: FireOutcome["status"] | null }> {
  const staleBefore = new Date(Date.now() - NUTRITION_STALE_MINUTES * 60_000).toISOString();
  const notOlderThan = new Date(Date.now() - NUTRITION_MAX_AGE_HOURS * 3600_000).toISOString();

  const { data: oldest, error } = await supabase
    .from("meals")
    .select("created_at")
    .eq("status", "pending_analysis")
    .lt("created_at", staleBefore)
    .gte("created_at", notOlderThan)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`lecture meals : ${error.message}`);
  if (!oldest) return { stalePending: false, outcome: null };

  // Une demande en file suffit (l'agent lit tous les repas en attente). Et pas plus de
  // NUTRITION_MAX_RELAUNCHES déclenchements depuis ce repas : une photo illisible ne doit pas boucler.
  const nutritionFires = () =>
    supabase.from("fire_requests").select("id", { count: "exact", head: true }).eq("agent_slug", "nutrition");
  const [{ count: queued }, { count: recent }, { count: sinceOldest }] = await Promise.all([
    nutritionFires().eq("status", "pending"),
    nutritionFires().gte("created_at", staleBefore),
    nutritionFires().gte("created_at", oldest.created_at),
  ]);
  if (queued || recent || (sinceOldest ?? 0) >= NUTRITION_MAX_RELAUNCHES) return { stalePending: true, outcome: null };

  const outcome = await requestFire(supabase, "nutrition", NUTRITION_TEXT);
  return { stalePending: true, outcome: outcome.status };
}

// (c) Publication LinkedIn opt-in (auto_publish coché par Grégoire, post par post).
async function socialAutoPublish(supabase: Admin): Promise<{ due: number; outcome: FireOutcome["status"] | null }> {
  const { count: due, error } = await supabase
    .from("social_posts")
    .select("id", { count: "exact", head: true })
    .eq("status", "approved")
    .eq("auto_publish", true)
    .lte("scheduled_for", new Date().toISOString())
    .is("published_url", null);
  if (error) throw new Error(`lecture social_posts : ${error.message}`);
  if (!due) return { due: 0, outcome: null };

  // Une demande en file ou récente suffit : l'agent publie tous les posts dus.
  const recentSince = new Date(Date.now() - SOCIAL_RECENT_MINUTES * 60_000).toISOString();
  const { count: inFlight, error: fireError } = await supabase
    .from("fire_requests")
    .select("id", { count: "exact", head: true })
    .eq("agent_slug", "social")
    .or(`status.eq.pending,created_at.gte."${recentSince}"`);
  if (fireError) throw new Error(`lecture fire_requests : ${fireError.message}`);
  if (inFlight) return { due, outcome: null };

  const outcome = await requestFire(supabase, "social", SOCIAL_PUBLISH_TEXT, {
    coalesceSeconds: SOCIAL_RECENT_MINUTES * 60,
  });
  return { due, outcome: outcome.status };
}

// (d) Rétention des leads perdus (spec, Sécurité > Prospection).
async function purgeLostLeads(supabase: Admin) {
  const { data, error } = await supabase.rpc("purge_lost_leads");
  if (error) throw new Error(`purge_lost_leads : ${error.message}`);
  return data ?? 0;
}

export async function GET(request: NextRequest) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const supabase = createAdminClient();
  const errors: string[] = [];
  const step = async <T,>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[cron/tick] ${name} : ${message}`);
      errors.push(`${name} : ${message}`);
      return null;
    }
  };

  const schedules = await step("horaires", () => runSchedules(supabase));
  const replay = await step("rejeu", () => replayPending(supabase));
  const staleRuns = await step("interrompues", () => reapStaleRuns(supabase));
  const nutrition = await step("nutrition", () => nutritionSafetyNet(supabase));
  const socialPublish = await step("social", () => socialAutoPublish(supabase));

  const { hour, minute } = parisClock();
  const dailySlot = (hour === 3 && minute < 10) || request.nextUrl.searchParams.get("daily") === "1";
  const purgedLeads = dailySlot ? await step("purge", () => purgeLostLeads(supabase)) : null;

  return NextResponse.json(
    {
      ok: errors.length === 0,
      at: new Date().toISOString(),
      schedules,
      replay,
      staleRuns,
      nutrition,
      socialPublish,
      daily: dailySlot ? { purgedLeads } : null,
      errors,
    },
    { status: errors.length === 0 ? 200 : 500 },
  );
}
