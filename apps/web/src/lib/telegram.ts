import "server-only";
import { z } from "zod";
import { NOTIFICATION_LEVEL_LABELS } from "@hapaxio/shared/constants";
import type { BriefingRow, MealRow, NotificationRow, TaskRow } from "@hapaxio/shared/database";
import { normalizePlan } from "@/components/today/plan";
import { formatDate, formatDateTime, formatTime, todayParis } from "@/lib/format";
import { effectiveMeal, formatQuantity, type MealInput } from "@/lib/nutrition";
import { secretMatches } from "@/lib/secrets";

// Bot Telegram personnel : appels à l'API Bot (serveur uniquement, le jeton ne quitte jamais le serveur),
// mise en forme des messages (HTML Telegram) et routage des mises à jour reçues par le webhook.
// Les textes écrits par les agents sont des données : toujours échappés avant envoi.

const API_BASE = "https://api.telegram.org";
const TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 30_000;
export const MAX_MESSAGE_LENGTH = 4096;
// getFile ne sert pas les fichiers de plus de 20 Mo.
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export function isTelegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_WEBHOOK_SECRET);
}

function botToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new TelegramError("TELEGRAM_BOT_TOKEN manquant");
  return token;
}

// Telegram n'accepte que [A-Za-z0-9_-], 1 à 256 caractères, pour secret_token.
export function webhookSecret(): string {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) throw new TelegramError("TELEGRAM_WEBHOOK_SECRET manquant");
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
    throw new TelegramError("TELEGRAM_WEBHOOK_SECRET : lettres, chiffres, _ et - uniquement (256 au plus)");
  }
  return secret;
}

export function siteUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : null;
}

// Telegram n'appelle qu'une URL publique en https : null si l'URL convient, sinon la raison.
export function publicUrlProblem(url: string | null): string | null {
  if (!url) return "NEXT_PUBLIC_SITE_URL n'est pas défini.";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return `NEXT_PUBLIC_SITE_URL n'est pas une URL valide (${url}).`;
  }
  const host = parsed.hostname.toLowerCase();
  const local =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "[::1]" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "0.0.0.0";
  if (local) {
    return `NEXT_PUBLIC_SITE_URL pointe vers ${parsed.host} : Telegram ne peut pas joindre une adresse locale. Utilise l'URL publique du déploiement (https).`;
  }
  if (parsed.protocol !== "https:") return "Telegram exige une URL en https pour le webhook.";
  return null;
}

// ---------------------------------------------------------------------------
// Appels à l'API Bot
// ---------------------------------------------------------------------------

export class TelegramError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "TelegramError";
  }
}

const apiResponse = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  description: z.string().optional(),
  error_code: z.number().optional(),
});

// Les messages d'erreur ne contiennent jamais l'URL appelée (elle contient le jeton).
async function call<T>(method: string, body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/bot${botToken()}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof TelegramError) throw err;
    const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new TelegramError(`Telegram ${method} : ${timeout ? "délai dépassé" : "réseau injoignable"}`);
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new TelegramError(`Telegram ${method} : réponse illisible (HTTP ${res.status})`, res.status);
  }
  const parsed = apiResponse.safeParse(json);
  if (!parsed.success || !parsed.data.ok) {
    const description = parsed.success ? parsed.data.description : undefined;
    throw new TelegramError(`Telegram ${method} : ${description ?? `HTTP ${res.status}`}`, res.status);
  }
  const result = schema.safeParse(parsed.data.result);
  if (!result.success) throw new TelegramError(`Telegram ${method} : réponse inattendue`);
  return result.data;
}

export async function sendMessage(chatId: number, html: string): Promise<void> {
  await call(
    "sendMessage",
    {
      chat_id: chatId,
      text: fitMessage(html),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    },
    z.unknown(),
  );
}

const botUser = z.object({ id: z.number(), is_bot: z.boolean(), username: z.string(), first_name: z.string() });
export type BotUser = z.infer<typeof botUser>;

export function getMe(): Promise<BotUser> {
  return call("getMe", {}, botUser);
}

export async function setWebhook(url: string): Promise<void> {
  await call(
    "setWebhook",
    { url, secret_token: webhookSecret(), allowed_updates: ["message"], max_connections: 10 },
    z.unknown(),
  );
}

const fileInfo = z.object({ file_id: z.string(), file_size: z.number().optional(), file_path: z.string().optional() });

export function getFile(fileId: string) {
  return call("getFile", { file_id: fileId }, fileInfo);
}

// Télécharge un fichier envoyé au bot (photo de repas). Taille plafonnée, délai maximal.
export async function downloadFile(fileId: string): Promise<{ data: Buffer; filePath: string }> {
  const info = await getFile(fileId);
  if (!info.file_path) throw new TelegramError("Telegram getFile : fichier indisponible");
  if ((info.file_size ?? 0) > MAX_FILE_BYTES) throw new TelegramError("Fichier trop lourd (20 Mo au plus)");
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/file/bot${botToken()}/${info.file_path}`, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new TelegramError("Téléchargement du fichier Telegram impossible");
  }
  if (!res.ok) throw new TelegramError(`Téléchargement du fichier Telegram : HTTP ${res.status}`, res.status);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.byteLength > MAX_FILE_BYTES) throw new TelegramError("Fichier trop lourd (20 Mo au plus)");
  return { data, filePath: info.file_path };
}

// ---------------------------------------------------------------------------
// HTML Telegram : échappement et longueur
// ---------------------------------------------------------------------------

// Seuls <, > et & sont à échapper dans le texte ; " aussi dans un attribut (href).
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function link(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

// Coupe un texte brut (avant échappement), sans couper un caractère composé de deux unités UTF-16.
export function truncateText(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars
    .slice(0, Math.max(0, max - 1))
    .join("")
    .trimEnd()}…`;
}

const TOKEN = /<\/?([a-z]+)(?:\s[^>]*)?>|&(?:[a-z]+|#\d+|#x[\da-f]+);|[\s\S]/giu;

// Ramène un message HTML à la limite de Telegram sans couper une balise ni une entité,
// en refermant les balises ouvertes. La longueur est mesurée sur le HTML (majorant de la longueur affichée).
export function fitMessage(html: string, max: number = MAX_MESSAGE_LENGTH): string {
  if (html.length <= max) return html;
  const suffix = "…";
  const closingLength = (tags: string[]) => tags.reduce((n, tag) => n + tag.length + 3, 0);
  let open: string[] = [];
  let out = "";
  for (const match of html.matchAll(TOKEN)) {
    const token = match[0];
    const tag = match[1]?.toLowerCase();
    let next = open;
    if (tag && token.startsWith("</")) {
      const i = open.lastIndexOf(tag);
      next = i >= 0 ? [...open.slice(0, i), ...open.slice(i + 1)] : open;
    } else if (tag) {
      next = [...open, tag];
    }
    if (out.length + token.length + suffix.length + closingLength(next) > max) break;
    out += token;
    open = next;
  }
  const closing = [...open]
    .reverse()
    .map((t) => `</${t}>`)
    .join("");
  return `${out.trimEnd()}${suffix}${closing}`;
}

// Lien absolu : chemin interne (« /today ») rattaché à l'URL du site, ou URL http(s) telle quelle.
export function absoluteLink(target: string | null | undefined, site: string | null): string | null {
  const value = target?.trim();
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) {
    if (!site) return null;
    try {
      return new URL(value, `${site}/`).href;
    } catch {
      return null;
    }
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

// Markdown d'un agent -> texte brut lisible (extrait de briefing).
export function plainText(md: string): string {
  return md
    .replace(/```[^\n]*\n?/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

const BRIEFING_TITLES: Record<BriefingRow["kind"], string> = {
  morning: "Briefing du matin",
  evening: "Bilan du soir",
  weekly: "Bilan de la semaine",
};

function footerLink(path: string, label: string, site: string | null): string | null {
  const href = absoluteLink(path, site);
  return href ? link(href, label) : null;
}

function join(parts: (string | null | undefined | false)[]): string {
  return parts.filter((p): p is string => typeof p === "string" && p !== "").join("\n");
}

function numberedList(items: string[], maxLength: number): string {
  return items.map((item, i) => `${i + 1}. ${escapeHtml(truncateText(item.trim(), maxLength))}`).join("\n");
}

export function formatBriefing(
  briefing: Pick<BriefingRow, "kind" | "date" | "content_md" | "plan">,
  site: string | null,
): string {
  const plan = normalizePlan(briefing.plan);
  const blocks = plan.blocks.slice(0, 15).map((b) => {
    const time = b.end ? `${b.start}–${b.end}` : b.start;
    return `${time} · ${escapeHtml(truncateText(b.title.trim(), 160))}`;
  });
  const sections = [
    `<b>${BRIEFING_TITLES[briefing.kind]}</b> · ${escapeHtml(formatDate(briefing.date, { weekday: "long", day: "numeric", month: "long" }))}`,
  ];
  if (plan.priorities.length > 0) sections.push(join(["<b>Priorités</b>", numberedList(plan.priorities, 200)]));
  if (blocks.length > 0) {
    const more = plan.blocks.length > blocks.length ? `… et ${plan.blocks.length - blocks.length} autres créneaux` : null;
    sections.push(join(["<b>Plan</b>", ...blocks, more]));
  }
  // Sans plan structuré (bilan du soir, par exemple) : un extrait du texte.
  if (plan.priorities.length === 0 && blocks.length === 0) {
    const excerpt = plainText(briefing.content_md ?? "");
    if (excerpt) sections.push(escapeHtml(truncateText(excerpt, 1500)));
  }
  sections.push(footerLink("/today", "Ouvrir Aujourd'hui", site) ?? "");
  return fitMessage(sections.filter(Boolean).join("\n\n"));
}

export function formatNotification(
  notification: Pick<NotificationRow, "level" | "title" | "body" | "link">,
  site: string | null,
): string {
  const href = absoluteLink(notification.link, site);
  const body = notification.body?.trim();
  return fitMessage(
    join([
      `<b>${escapeHtml(NOTIFICATION_LEVEL_LABELS[notification.level] ?? "Info")}</b> · ${escapeHtml(truncateText(notification.title.trim(), 300))}`,
      body ? `\n${escapeHtml(truncateText(body, 3000))}` : null,
      href ? `\n${link(href, "Ouvrir")}` : null,
    ]),
  );
}

export function formatMeal(meal: MealInput & Pick<MealRow, "eaten_at">, site: string | null): string {
  const eff = effectiveMeal(meal);
  const health = footerLink("/health", "Voir dans Santé", site);
  const range =
    eff.kcalLow !== null && eff.kcalHigh !== null
      ? ` (${Math.round(eff.kcalLow).toLocaleString("fr-FR")}–${Math.round(eff.kcalHigh).toLocaleString("fr-FR")})`
      : "";
  const kcal = eff.kcal !== null ? `<b>${escapeHtml(formatQuantity(eff.kcal, "kcal"))}</b>${escapeHtml(range)}` : "Calories non estimées";
  const macros = [
    `Protéines ${formatQuantity(eff.protein_g, "g")}`,
    `Glucides ${formatQuantity(eff.carbs_g, "g")}`,
    `Lipides ${formatQuantity(eff.fat_g, "g")}`,
  ].join(" · ");
  return fitMessage(
    join([
      `<b>Repas analysé</b> · ${escapeHtml(formatTime(meal.eaten_at))}`,
      eff.description ? escapeHtml(truncateText(eff.description.trim(), 600)) : null,
      "",
      kcal,
      escapeHtml(macros),
      eff.lowConfidence ? "\nEstimation peu sûre : précise le repas dans Santé pour corriger." : null,
      health ? `\n${health}` : null,
    ]),
  );
}

export type TodayTask = Pick<TaskRow, "title" | "priority" | "due_at">;

export function formatToday(
  input: { date: string; briefing: Pick<BriefingRow, "plan"> | null; tasks: TodayTask[] },
  site: string | null,
): string {
  const priorities = input.briefing ? normalizePlan(input.briefing.plan).priorities : [];
  const tasks = input.tasks.filter((t) => t.priority === 1 || t.priority === 2);
  const shown = tasks.slice(0, 15);
  const taskLines = shown.map((t) => {
    let due = "";
    if (t.due_at) {
      const sameDay = todayParis(new Date(t.due_at)) === input.date;
      due = ` (${sameDay ? `aujourd'hui ${formatTime(t.due_at)}` : formatDateTime(t.due_at)})`;
    }
    const mark = t.priority === 1 ? "• <b>!</b> " : "• ";
    return `${mark}${escapeHtml(truncateText(t.title.trim(), 160))}${escapeHtml(due)}`;
  });

  const sections = [
    `<b>Aujourd'hui</b> · ${escapeHtml(formatDate(input.date, { weekday: "long", day: "numeric", month: "long" }))}`,
    priorities.length > 0
      ? join(["<b>Priorités</b>", numberedList(priorities, 200)])
      : "Pas encore de briefing aujourd'hui.",
    shown.length > 0
      ? join([
          "<b>Tâches prioritaires</b>",
          ...taskLines,
          tasks.length > shown.length ? `… et ${tasks.length - shown.length} autres` : null,
        ])
      : "Aucune tâche prioritaire ouverte.",
    footerLink("/today", "Ouvrir Aujourd'hui", site) ?? "",
  ];
  return fitMessage(sections.filter(Boolean).join("\n\n"));
}

export const HELP_MESSAGE = [
  "<b>hapaxio</b> · commandes",
  "",
  "/aujourdhui : priorités du jour et tâches importantes",
  "/aide : cette aide",
  "",
  "Envoie une <b>photo</b> de repas (avec une légende si tu veux) : elle est analysée par l'agent nutrition.",
  "Écris un <b>message</b> : il est transmis à Jarvis, qui répond ici.",
].join("\n");

export const LINKED_MESSAGE = "Connecté à hapaxio. Écris /aide pour voir ce que je sais faire.";
export const TEST_MESSAGE = "<b>Message test</b>\nhapaxio peut t'écrire ici.";

// Réponse au déclenchement de Jarvis pour un message libre.
export function jarvisReply(outcome: { status: "sent" | "pending" | "coalesced" | "failed" | "refused"; reason?: string | null }) {
  const reason = outcome.reason ? escapeHtml(truncateText(outcome.reason, 300)) : null;
  switch (outcome.status) {
    case "sent":
      return "Transmis à Jarvis. Il te répond ici dans quelques minutes.";
    case "coalesced":
      return "Une demande à Jarvis est déjà en cours.";
    case "pending":
      return `Demande en attente${reason ? ` (${reason})` : ""}. Elle sera transmise à Jarvis automatiquement.`;
    case "failed":
      return `Échec de l'envoi à Jarvis${reason ? ` : ${reason}` : ""}.`;
    case "refused":
      return `Demande refusée${reason ? ` : ${reason}` : ""}.`;
  }
}

export function mealReceivedReply(outcome: { status: "sent" | "pending" | "coalesced" | "failed" | "refused"; reason?: string | null }) {
  switch (outcome.status) {
    case "sent":
    case "coalesced":
      return "Repas reçu, analyse en cours.";
    case "pending":
    case "failed":
      return "Repas reçu. L'analyse sera relancée automatiquement.";
    case "refused":
      return `Repas enregistré, mais l'analyse n'a pas été lancée${outcome.reason ? ` : ${escapeHtml(truncateText(outcome.reason, 200))}` : ""}.`;
  }
}

// ---------------------------------------------------------------------------
// Routage des mises à jour du webhook (pur, testé)
// ---------------------------------------------------------------------------

const photoSize = z.object({
  file_id: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
  file_size: z.number().optional(),
});

const updateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      message_id: z.number(),
      date: z.number().optional(),
      chat: z.object({ id: z.number(), type: z.string() }),
      text: z.string().optional(),
      caption: z.string().optional(),
      photo: z.array(photoSize).optional(),
      document: z
        .object({ file_id: z.string(), mime_type: z.string().optional(), file_size: z.number().optional() })
        .optional(),
    })
    .optional(),
});

export type TelegramLinkState = { chat_id: number | null; link_code: string | null; codeValid: boolean };

export type WebhookAction =
  | { kind: "ignore" }
  | { kind: "link"; chatId: number }
  | { kind: "today"; chatId: number }
  | { kind: "help"; chatId: number }
  | { kind: "photo"; chatId: number; fileId: string; fileSize: number | null; caption: string | null; sentAt: string | null }
  | { kind: "text"; chatId: number; text: string }
  | { kind: "unsupported"; chatId: number };

export const MAX_REQUEST_LENGTH = 2000;

function command(text: string): { name: string; arg: string } | null {
  const m = text.trim().match(/^\/([A-Za-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  return { name: m[1].toLowerCase(), arg: (m[2] ?? "").trim() };
}

// Décide quoi faire d'une mise à jour, sans effet de bord. Tout ce qui ne vient pas du chat lié est ignoré,
// sauf « /start <code> » avec le code de liaison en cours de validité, dans une conversation privée.
export function routeUpdate(raw: unknown, state: TelegramLinkState): WebhookAction {
  const parsed = updateSchema.safeParse(raw);
  const message = parsed.success ? parsed.data.message : undefined;
  if (!message) return { kind: "ignore" };
  const chatId = message.chat.id;
  const text = message.text?.trim() ?? "";
  const cmd = text ? command(text) : null;

  if (cmd?.name === "start" && cmd.arg && message.chat.type === "private") {
    if (state.codeValid && state.link_code && secretMatches(cmd.arg, state.link_code)) return { kind: "link", chatId };
    if (state.chat_id !== chatId) return { kind: "ignore" };
  }

  if (state.chat_id === null || state.chat_id !== chatId) return { kind: "ignore" };

  if (cmd) {
    if (cmd.name === "aujourdhui" || cmd.name === "today") return { kind: "today", chatId };
    return { kind: "help", chatId };
  }

  const sentAt = message.date ? new Date(message.date * 1000).toISOString() : null;
  const caption = message.caption?.trim() ? truncateText(message.caption.trim(), 1000) : null;
  if (message.photo && message.photo.length > 0) {
    const largest = [...message.photo].sort(
      (a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0) || (b.file_size ?? 0) - (a.file_size ?? 0),
    )[0];
    return { kind: "photo", chatId, fileId: largest.file_id, fileSize: largest.file_size ?? null, caption, sentAt };
  }
  if (message.document?.mime_type?.startsWith("image/")) {
    return {
      kind: "photo",
      chatId,
      fileId: message.document.file_id,
      fileSize: message.document.file_size ?? null,
      caption,
      sentAt,
    };
  }
  if (text) return { kind: "text", chatId, text: truncateText(text, MAX_REQUEST_LENGTH) };
  return { kind: "unsupported", chatId };
}
