"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AGENT_MODELS, isAgentSlug } from "@hapaxio/shared/constants";
import { getSessionOrThrow } from "@/lib/auth";
import { requestFire } from "@/lib/fire";
import { publicUrlProblem, siteUrl } from "@/lib/telegram";
import { summarizeFire, type FireActionResult } from "@/components/agents/fire-result";

type ActionResult = { ok: true } | { ok: false; error: string };

const enabledInput = z.object({ id: z.uuid(), enabled: z.boolean() });

export async function setAgentEnabled(input: z.input<typeof enabledInput>): Promise<ActionResult> {
  const parsed = enabledInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Entrée invalide" };
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase.from("agents").update({ enabled: parsed.data.enabled }).eq("id", parsed.data.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/agents");
  return { ok: true };
}

const modelInput = z.object({
  id: z.uuid(),
  model: z.enum(AGENT_MODELS.map((m) => m.id) as [string, ...string[]], "Modèle inconnu"),
});

export async function setAgentModel(input: z.input<typeof modelInput>): Promise<ActionResult> {
  const parsed = modelInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Entrée invalide" };
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase.from("agents").update({ model: parsed.data.model }).eq("id", parsed.data.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/agents");
  return { ok: true };
}

// Même modèle pour tous les agents.
export async function setAllAgentsModel(model: string): Promise<ActionResult> {
  const parsed = modelInput.shape.model.safeParse(model);
  if (!parsed.success) return { ok: false, error: "Modèle inconnu" };
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase.from("agents").update({ model: parsed.data }).neq("model", parsed.data);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/agents");
  return { ok: true };
}

// Planification : pg_cron (Supabase) appellera /api/cron/tick toutes les 5 minutes avec CRON_SECRET.
export async function enableScheduling(): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const secret = process.env.CRON_SECRET;
  if (!secret) return { ok: false, error: "CRON_SECRET manquant sur le serveur" };
  const site = siteUrl();
  const problem = publicUrlProblem(site);
  if (problem || !site) return { ok: false, error: problem ?? "NEXT_PUBLIC_SITE_URL manquant" };
  const { error } = await supabase.rpc("configure_tick", { p_url: `${site}/api/cron/tick`, p_secret: secret });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/agents");
  return { ok: true };
}

export async function runAgentNow(slug: string): Promise<FireActionResult> {
  if (!isAgentSlug(slug)) return { ok: false, error: "Agent inconnu" };
  const { supabase } = await getSessionOrThrow();
  const outcome = await requestFire(supabase, slug, "Lancement manuel depuis le dashboard : exécute ta mission habituelle.");
  revalidatePath("/agents");
  return { ok: true, fire: summarizeFire(outcome) };
}
