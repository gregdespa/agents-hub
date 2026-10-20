"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isAgentSlug } from "@hapaxio/shared/constants";
import { getSessionOrThrow } from "@/lib/auth";
import { requestFire } from "@/lib/fire";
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

const routineRefInput = z.object({
  id: z.uuid(),
  routineRef: z.string().trim().max(200, "200 caractères au maximum"),
});

export async function updateRoutineRef(input: z.input<typeof routineRefInput>): Promise<ActionResult> {
  const parsed = routineRefInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Entrée invalide" };
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase
    .from("agents")
    .update({ routine_ref: parsed.data.routineRef || null })
    .eq("id", parsed.data.id);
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
