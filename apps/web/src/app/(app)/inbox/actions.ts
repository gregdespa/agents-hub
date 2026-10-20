"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Json } from "@hapaxio/shared/database";
import { getSessionOrThrow } from "@/lib/auth";
import { decideApproval } from "@/lib/approvals";

export type DecideActionResult = { ok: true; warnings: string[] } | { ok: false; error: string };

const schema = z.object({
  id: z.uuid(),
  decision: z.enum(["approved", "rejected"]),
  payload: z.record(z.string(), z.json()).optional(),
  note: z.string().max(2000).optional(),
});

export type DecideActionInput = {
  id: string;
  decision: "approved" | "rejected";
  payload?: Record<string, unknown>;
  note?: string;
};

export async function decideApprovalAction(input: DecideActionInput): Promise<DecideActionResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Requête invalide." };

  const { id, decision, payload, note } = parsed.data;
  const result = await decideApproval(supabase, id, { decision, editedPayload: payload as Json | undefined, note });
  if (!result.ok) return { ok: false, error: result.error };

  for (const path of ["/inbox", "/today", "/leads", "/stage", "/social"]) revalidatePath(path);
  return { ok: true, warnings: result.warnings };
}
