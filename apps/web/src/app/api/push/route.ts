import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { bearerMatches } from "@/lib/secrets";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatBriefing, formatMeal, formatNotification, isTelegramConfigured, sendMessage, siteUrl } from "@/lib/telegram";
import { loadTelegramSetting } from "@/lib/telegram-bot";

// Appelée par la base (pg_net, supabase/migrations/20261021000004_push_telegram.sql) après l'insertion
// d'une notification urgente ou marquée push, d'un briefing matin ou soir, ou l'analyse d'un repas
// envoyé par Telegram. Secret : Authorization: Bearer <CRON_SECRET> (enregistré par configure_push).

const Body = z.object({ type: z.enum(["notification", "briefing", "meal"]), id: z.uuid() });

type Admin = ReturnType<typeof createAdminClient>;
type Outcome = { sent: boolean; reason?: string };

async function pushNotification(supabase: Admin, chatId: number, id: string): Promise<Outcome> {
  // Réservation : pushed_at n'est rempli qu'une fois, la notification ne part jamais deux fois.
  const { data: claimed, error } = await supabase
    .from("notifications")
    .update({ pushed_at: new Date().toISOString() })
    .eq("id", id)
    .is("pushed_at", null)
    .select("level, title, body, link")
    .maybeSingle();
  if (error) throw new Error(`notifications : ${error.message}`);
  if (!claimed) return { sent: false, reason: "introuvable ou déjà envoyée" };
  try {
    await sendMessage(chatId, formatNotification(claimed, siteUrl()));
  } catch (err) {
    // Échec d'envoi : la notification reste marquée non poussée.
    await supabase.from("notifications").update({ pushed_at: null }).eq("id", id);
    throw err;
  }
  return { sent: true };
}

async function pushBriefing(supabase: Admin, chatId: number, id: string): Promise<Outcome> {
  const { data, error } = await supabase
    .from("briefings")
    .select("kind, date, content_md, plan")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`briefings : ${error.message}`);
  if (!data) return { sent: false, reason: "introuvable" };
  if (data.kind === "weekly") return { sent: false, reason: "bilan hebdomadaire non poussé" };
  await sendMessage(chatId, formatBriefing(data, siteUrl()));
  return { sent: true };
}

async function pushMeal(supabase: Admin, chatId: number, id: string): Promise<Outcome> {
  const { data, error } = await supabase
    .from("meals")
    .select("eaten_at, description, kcal, kcal_low, kcal_high, protein_g, carbs_g, fat_g, confidence, status, user_correction, source")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`meals : ${error.message}`);
  if (!data) return { sent: false, reason: "introuvable" };
  if (data.source !== "telegram" || data.status !== "analyzed") return { sent: false, reason: "non concerné" };
  await sendMessage(chatId, formatMeal(data, siteUrl()));
  return { sent: true };
}

export async function POST(request: NextRequest) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON attendu" }, { status: 400 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Attendu : {type, id}" }, { status: 400 });
  const { type, id } = parsed.data;

  if (!isTelegramConfigured()) return NextResponse.json({ ok: true, sent: false, reason: "bot non configuré" });

  try {
    const supabase = createAdminClient();
    const { value } = await loadTelegramSetting(supabase);
    if (value.chat_id === null) return NextResponse.json({ ok: true, sent: false, reason: "compte non lié" });

    const outcome =
      type === "notification"
        ? await pushNotification(supabase, value.chat_id, id)
        : type === "briefing"
          ? await pushBriefing(supabase, value.chat_id, id)
          : await pushMeal(supabase, value.chat_id, id);
    return NextResponse.json({ ok: true, ...outcome });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[push] ${type} ${id} : ${message}`);
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
