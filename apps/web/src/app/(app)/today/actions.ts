"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionOrThrow } from "@/lib/auth";
import { requestFire } from "@/lib/fire";
import { summarizeFire, type FireActionResult } from "@/components/agents/fire-result";

type ActionResult = { ok: true } | { ok: false; error: string };

const taskStatusInput = z.object({
  id: z.uuid(),
  status: z.enum(["todo", "doing", "done"]),
});

export async function setTaskStatus(input: z.input<typeof taskStatusInput>): Promise<ActionResult> {
  const parsed = taskStatusInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Statut invalide" };
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase.from("tasks").update({ status: parsed.data.status }).eq("id", parsed.data.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/today");
  return { ok: true };
}

const newTaskInput = z.object({
  title: z.string().trim().min(1, "Titre requis").max(300, "Titre trop long"),
  project: z.enum(["shakeup", "hapaxio", "perso", "ecole"]).nullable().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
});

export async function createTask(input: z.input<typeof newTaskInput>): Promise<ActionResult> {
  const parsed = newTaskInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Tâche invalide" };
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase.from("tasks").insert({
    title: parsed.data.title,
    project: parsed.data.project ?? null,
    priority: parsed.data.priority ?? 2,
    source: "user",
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/today");
  return { ok: true };
}

export async function markNotificationRead(id: string): Promise<ActionResult> {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return { ok: false, error: "Notification invalide" };
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", parsed.data)
    .is("read_at", null);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/today");
  return { ok: true };
}

const askInput = z.string().trim().min(1, "Écris ta demande").max(4000, "Demande trop longue (4 000 caractères max.)");

export async function askJarvis(text: string): Promise<FireActionResult> {
  const parsed = askInput.safeParse(text);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Demande invalide" };
  const { supabase } = await getSessionOrThrow();
  const outcome = await requestFire(supabase, "jarvis", parsed.data);
  revalidatePath("/today");
  return { ok: true, fire: summarizeFire(outcome) };
}
