import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAgentSlug } from "@hapaxio/shared/constants";
import { requestFire, type FireOutcome } from "@/lib/fire";
import { createClient } from "@/lib/supabase/server";

// Déclenche un agent depuis le dashboard (« Demande à Jarvis », « Lancer maintenant »…).
// La clé API Claude reste côté serveur (lib/fire -> /api/run -> lib/agents/run).

const Body = z.object({
  text: z.string().trim().min(1, "Texte vide").max(4000, "4000 caractères au maximum"),
});

// Les photos de repas envoyées dans la même minute ne déclenchent qu'une analyse :
// l'agent nutrition lit de toute façon tous les repas en attente.
const COALESCE_SECONDS: Partial<Record<string, number>> = { nutrition: 60 };

const HTTP_STATUS: Record<FireOutcome["status"], number> = {
  sent: 200,
  coalesced: 200,
  pending: 202, // accepté, rejoué par /api/cron/tick
  failed: 502, // lancement impossible (configuration, budget, erreurs répétées)
  refused: 409, // agent désactivé ou demande non enregistrée
};

export async function POST(request: NextRequest, ctx: { params: Promise<{ agent: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const { agent } = await ctx.params;
  if (!isAgentSlug(agent)) return NextResponse.json({ error: "Agent inconnu" }, { status: 404 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON attendu" }, { status: 400 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Demande invalide" }, { status: 400 });
  }

  const outcome = await requestFire(supabase, agent, parsed.data.text, { coalesceSeconds: COALESCE_SECONDS[agent] });
  return NextResponse.json(outcome, { status: HTTP_STATUS[outcome.status] });
}
