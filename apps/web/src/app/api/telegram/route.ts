import { after, NextResponse, type NextRequest } from "next/server";
import { secretMatches } from "@/lib/secrets";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleUpdate } from "@/lib/telegram-bot";

// Webhook du bot Telegram (setWebhook depuis /settings). Telegram envoie l'en-tête
// X-Telegram-Bot-Api-Secret-Token = TELEGRAM_WEBHOOK_SECRET ; sans lui, rien n'est lu.
// Réponse 200 immédiate (sinon Telegram renvoie la mise à jour) ; le traitement se fait après la réponse.

export async function POST(request: NextRequest) {
  if (!secretMatches(request.headers.get("x-telegram-bot-api-secret-token"), process.env.TELEGRAM_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  let update: unknown;
  try {
    update = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }

  after(async () => {
    try {
      await handleUpdate(createAdminClient(), update);
    } catch (err) {
      console.error(`[telegram] ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  return NextResponse.json({ ok: true });
}
