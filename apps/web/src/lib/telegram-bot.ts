import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@hapaxio/shared/database";
import { uploadImageFromServer } from "@/lib/cloudinary";
import { requestFire } from "@/lib/fire";
import { todayParis } from "@/lib/format";
import { parseSetting, type TelegramSetting } from "@/lib/settings";
import {
  HELP_MESSAGE,
  LINKED_MESSAGE,
  MAX_FILE_BYTES,
  downloadFile,
  formatToday,
  jarvisReply,
  mealReceivedReply,
  routeUpdate,
  sendMessage,
  siteUrl,
  type WebhookAction,
} from "@/lib/telegram";

// Lecture et écriture du réglage « telegram », et traitement des messages reçus par le webhook.

type Client = SupabaseClient<Database>;

// Un lien de liaison n'est valable que peu de temps après « Connecter Telegram ».
export const LINK_CODE_TTL_MINUTES = 30;
const NUTRITION_FIRE_TEXT = "Analyse les repas en attente.";

export async function loadTelegramSetting(supabase: Client): Promise<{ value: TelegramSetting; updatedAt: string | null }> {
  const { data, error } = await supabase.from("settings").select("value, updated_at").eq("key", "telegram").maybeSingle();
  if (error) throw new Error(`lecture settings.telegram : ${error.message}`);
  return { value: parseSetting("telegram", data?.value ?? undefined).value, updatedAt: data?.updated_at ?? null };
}

// owner_id est rempli par la base (public.owner_id()).
export async function saveTelegramSetting(supabase: Client, value: TelegramSetting): Promise<void> {
  const json = value as unknown as Json;
  const { data, error } = await supabase.from("settings").update({ value: json }).eq("key", "telegram").select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    const { error: insertError } = await supabase.from("settings").insert({ key: "telegram", value: json });
    if (insertError) throw new Error(insertError.message);
  }
}

export function linkCodeValid(updatedAt: string | null, now = Date.now()): boolean {
  if (!updatedAt) return false;
  const age = now - new Date(updatedAt).getTime();
  return Number.isFinite(age) && age >= 0 && age <= LINK_CODE_TTL_MINUTES * 60_000;
}

export async function buildTodayMessage(supabase: Client): Promise<string> {
  const date = todayParis();
  const [briefingRes, tasksRes] = await Promise.all([
    supabase
      .from("briefings")
      .select("plan")
      .eq("kind", "morning")
      .eq("date", date)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("tasks")
      .select("title, priority, due_at")
      .in("status", ["todo", "doing"])
      .in("priority", [1, 2])
      .order("priority", { ascending: true })
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(50),
  ]);
  if (briefingRes.error) throw new Error(briefingRes.error.message);
  if (tasksRes.error) throw new Error(tasksRes.error.message);
  return formatToday({ date, briefing: briefingRes.data, tasks: tasksRes.data ?? [] }, siteUrl());
}

async function handlePhoto(supabase: Client, action: Extract<WebhookAction, { kind: "photo" }>): Promise<string> {
  if (action.fileSize !== null && action.fileSize > MAX_FILE_BYTES) return "Photo trop lourde (20 Mo au plus).";
  const { data } = await downloadFile(action.fileId);
  const upload = await uploadImageFromServer("meal", data);
  const { error } = await supabase.from("meals").insert({
    photo_url: upload.url,
    photo_public_id: upload.publicId,
    eaten_at: action.sentAt ?? new Date().toISOString(),
    status: "pending_analysis",
    source: "telegram",
    user_correction: action.caption ? { description: action.caption } : null,
  });
  if (error) throw new Error(`insertion meals : ${error.message}`);
  // Plusieurs photos dans la même minute : un seul déclenchement.
  const outcome = await requestFire(supabase, "nutrition", NUTRITION_FIRE_TEXT, { coalesceSeconds: 60 });
  return mealReceivedReply({ status: outcome.status, reason: "reason" in outcome ? outcome.reason : null });
}

// Traite une mise à jour reçue (après vérification du secret par la route). Ne lève jamais :
// une erreur est journalisée sans contenu du message, et Grégoire reçoit un message court.
export async function handleUpdate(supabase: Client, update: unknown): Promise<WebhookAction["kind"]> {
  let action: WebhookAction = { kind: "ignore" };
  try {
    const { value, updatedAt } = await loadTelegramSetting(supabase);
    action = routeUpdate(update, {
      chat_id: value.chat_id,
      link_code: value.link_code,
      codeValid: linkCodeValid(updatedAt),
    });

    switch (action.kind) {
      case "ignore":
        return action.kind;
      case "link":
        await saveTelegramSetting(supabase, {
          ...value,
          chat_id: action.chatId,
          link_code: null,
          linked_at: new Date().toISOString(),
        });
        await sendMessage(action.chatId, LINKED_MESSAGE);
        return action.kind;
      case "help":
        await sendMessage(action.chatId, HELP_MESSAGE);
        return action.kind;
      case "today":
        await sendMessage(action.chatId, await buildTodayMessage(supabase));
        return action.kind;
      case "unsupported":
        await sendMessage(action.chatId, "Je comprends les messages texte et les photos. /aide pour la liste des commandes.");
        return action.kind;
      case "photo":
        await sendMessage(action.chatId, await handlePhoto(supabase, action));
        return action.kind;
      case "text": {
        const outcome = await requestFire(supabase, "jarvis", `Demande reçue sur Telegram : ${action.text}`);
        await sendMessage(
          action.chatId,
          jarvisReply({ status: outcome.status, reason: "reason" in outcome ? outcome.reason : null }),
        );
        return action.kind;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[telegram] ${action.kind} : ${message}`);
    if (action.kind !== "ignore") {
      const reply =
        action.kind === "photo" ? "Le repas n'a pas pu être enregistré. Réessaie, ou ajoute-le depuis hapaxio." : "Erreur côté hapaxio. Réessaie plus tard.";
      await sendMessage(action.chatId, reply).catch(() => undefined);
    }
    return action.kind;
  }
}
