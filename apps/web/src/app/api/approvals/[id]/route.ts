import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Json } from "@hapaxio/shared/database";
import { getSessionOrThrow } from "@/lib/auth";
import { decideApproval } from "@/lib/approvals";

// POST /api/approvals/[id] : décision sur une validation (spec, Dashboard web).
// Corps : {"decision": "approved" | "rejected", "payload"?: {...}, "note"?: "..."}.
// Utilisée par l'app mobile ; le dashboard passe par l'action serveur de /inbox (même logique).

const bodySchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  payload: z.record(z.string(), z.json()).optional(),
  note: z.string().max(2000).optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  let supabase;
  try {
    ({ supabase } = await getSessionOrThrow());
  } catch {
    return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Requête invalide", issues: z.flattenError(parsed.error).fieldErrors }, { status: 400 });
  }

  const { decision, payload, note } = parsed.data;
  const result = await decideApproval(supabase, id, { decision, editedPayload: payload as Json | undefined, note });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "already_decided" ? 409 : 500;
    return NextResponse.json({ error: result.error }, { status });
  }
  for (const path of ["/inbox", "/today", "/leads", "/stage", "/social"]) revalidatePath(path);
  return NextResponse.json({ approval: result.approval, status: result.status, warnings: result.warnings });
}
