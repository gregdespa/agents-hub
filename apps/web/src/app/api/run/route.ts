import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { executeFireRequest } from "@/lib/agents/run";
import { bearerMatches } from "@/lib/secrets";
import { createAdminClient } from "@/lib/supabase/admin";

// Exécute un agent pour une demande fire_requests déjà passée en « sent » par lib/fire.
// Appel interne du serveur (Authorization: Bearer <CRON_SECRET>) : réponse 202 immédiate, puis la boucle
// de l'agent tourne dans after(), dans la limite de durée de la fonction.

export const maxDuration = 300;

const Body = z.object({ id: z.uuid() });

export async function POST(request: NextRequest) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Identifiant attendu" }, { status: 400 });

  const admin = createAdminClient();
  // Réservation : turns passe de null à 0 une seule fois, un double appel n'exécute pas l'agent deux fois.
  const { data: claimed, error } = await admin
    .from("fire_requests")
    .update({ turns: 0 })
    .eq("id", parsed.data.id)
    .eq("status", "sent")
    .is("turns", null)
    .select("*")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!claimed) return NextResponse.json({ error: "Demande introuvable ou déjà en cours" }, { status: 409 });

  after(async () => {
    try {
      await executeFireRequest(admin, claimed);
    } catch (err) {
      console.error(`[api/run] ${claimed.agent_slug} : ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  return NextResponse.json({ ok: true, id: claimed.id }, { status: 202 });
}
