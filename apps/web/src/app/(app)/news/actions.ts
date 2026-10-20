"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionOrThrow } from "@/lib/auth";

export type ActionResult = { ok: true } | { ok: false; error: string };

const uuid = z.uuid();

export async function setRead(id: string, read: boolean): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success || typeof read !== "boolean") return { ok: false, error: "Requête invalide" };
  const { error } = await supabase
    .from("news_items")
    .update({ read_at: read ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/news");
  return { ok: true };
}

export async function setSaved(id: string, saved: boolean): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success || typeof saved !== "boolean") return { ok: false, error: "Requête invalide" };
  const { error } = await supabase.from("news_items").update({ saved }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/news");
  return { ok: true };
}

export async function markAllRead(): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  const { error } = await supabase
    .from("news_items")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/news");
  return { ok: true };
}
