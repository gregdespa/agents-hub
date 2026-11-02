import { z } from "zod";
import { DEFAULT_MONTHLY_BUDGET_USD, TIMEZONE } from "@hapaxio/shared/constants";
import type { GoalDomain, GoalRow, Json, SettingRow } from "@hapaxio/shared/database";

// Réglages lus par les agents (table settings, une ligne par clé) et objectifs (table goals).
// Les valeurs par défaut reprennent private.bootstrap_owner (supabase/migrations).
// Fichier sans dépendance serveur : utilisé par les pages, les actions et les formulaires.

const isoDate = z.iso.date({ error: "Date invalide (AAAA-MM-JJ)" });
const tag = z.string().trim().min(1, { error: "Valeur vide" }).max(80, { error: "80 caractères au plus" });
const language = z.enum(["fr", "en"], { error: "Langue : fr ou en" });

function unique<T>(items: T[], keyOf: (item: T) => string = (i) => String(i)) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = keyOf(item).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export const SOCIAL_PLATFORM_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  x: "X",
  instagram: "Instagram",
  threads: "Threads",
  bluesky: "Bluesky",
  tiktok: "TikTok",
  youtube: "YouTube",
  facebook: "Facebook",
};

export function platformLabel(slug: string) {
  return SOCIAL_PLATFORM_LABELS[slug] ?? slug;
}

export const LANGUAGE_LABELS = { fr: "Français", en: "Anglais" } as const;

// ---------------------------------------------------------------------------
// Schémas par clé
// ---------------------------------------------------------------------------

export const timezoneSchema = z.string().min(1);

export const senderIdentitySchema = z.object({
  name: z.string().trim().max(120, { error: "Nom : 120 caractères au plus" }),
  email: z.union([z.literal(""), z.email({ error: "Adresse e-mail invalide" })]),
  signature: z.string().max(2000, { error: "Signature : 2000 caractères au plus" }),
});

export const vipEntrySchema = z.object({
  name: z.string().trim().max(120, { error: "Nom : 120 caractères au plus" }),
  email: z.email({ error: "Adresse e-mail invalide" }),
});

export const vipListSchema = z
  .array(vipEntrySchema)
  .max(200, { error: "200 contacts au plus" })
  .superRefine((list, ctx) => {
    if (unique(list, (v) => v.email).length !== list.length) {
      ctx.addIssue({ code: "custom", message: "Une adresse figure deux fois" });
    }
  });

export const notificationRulesSchema = z.object({
  urgent_max_per_day: z
    .number({ error: "Nombre requis" })
    .int({ error: "Nombre entier" })
    .min(0, { error: "Au moins 0" })
    .max(10, { error: "10 au plus" }),
  vip_reply_is_urgent: z.boolean(),
  event_unprepared_hours: z
    .number({ error: "Nombre requis" })
    .int({ error: "Nombre entier" })
    .min(0, { error: "Au moins 0" })
    .max(72, { error: "72 h au plus" }),
  deadline_hours: z
    .number({ error: "Nombre requis" })
    .int({ error: "Nombre entier" })
    .min(1, { error: "Au moins 1 h" })
    .max(336, { error: "336 h au plus" }),
});

export const socialPlatformsSchema = z
  .array(
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9_.-]{0,30}$/, { error: "Plateforme : lettres minuscules, chiffres, - _ ." }),
  )
  .max(12, { error: "12 plateformes au plus" })
  .transform((list) => unique(list));

export const postLanguagesSchema = z.object({ shakeup: language, hapaxio: language, perso: language });

export const targetZonesSchema = z.object({
  shakeup: z
    .array(tag)
    .max(50, { error: "50 zones au plus" })
    .transform((l) => unique(l)),
  hapaxio: z
    .array(tag)
    .max(50, { error: "50 zones au plus" })
    .transform((l) => unique(l)),
});

export const cvMarkdownSchema = z.string().max(60_000, { error: "CV : 60 000 caractères au plus" });

export const stageCriteriaSchema = z.object({
  duration_months: z
    .number({ error: "Durée requise" })
    .int({ error: "Nombre entier de mois" })
    .min(1, { error: "Au moins 1 mois" })
    .max(12, { error: "12 mois au plus" }),
  year: z
    .number({ error: "Année requise" })
    .int({ error: "Année invalide" })
    .min(2025, { error: "Année invalide" })
    .max(2035, { error: "Année invalide" }),
  start_date: isoDate.nullable(),
  countries: z
    .array(tag)
    .max(30, { error: "30 pays au plus" })
    .transform((l) => unique(l)),
  notes: z.string().max(5000, { error: "Notes : 5000 caractères au plus" }),
});

export const newsSourcesSchema = z
  .array(z.url({ protocol: /^https?$/, error: "URL invalide (http ou https)" }))
  .max(50, { error: "50 sources au plus" })
  .transform((l) => unique(l));

// Liaison du bot Telegram : écrite uniquement par les actions dédiées de /settings et par le webhook.
// link_code : code à usage unique du lien t.me/<bot>?start=<code>, effacé une fois le compte lié.
export const telegramSchema = z.object({
  chat_id: z.number().int().nullable(),
  link_code: z
    .string()
    .regex(/^[A-Za-z0-9_-]{16,64}$/, { error: "Code de liaison invalide" })
    .nullable(),
  bot_username: z
    .string()
    .regex(/^\w{3,64}$/, { error: "Nom du bot invalide" })
    .nullable(),
  linked_at: z.iso.datetime({ offset: true }).nullable(),
});
export type TelegramSetting = z.output<typeof telegramSchema>;

// Budget mensuel de l'API Claude (dollars) : au-delà, les agents ne sont plus lancés (lib/fire.ts).
export const llmBudgetSchema = z.object({
  monthly_usd: z
    .number({ error: "Montant invalide" })
    .min(0, { error: "Montant positif attendu" })
    .max(1000, { error: "1000 $ au plus" }),
});

export const SETTING_SCHEMAS = {
  timezone: timezoneSchema,
  sender_identity: senderIdentitySchema,
  vip_list: vipListSchema,
  notification_rules: notificationRulesSchema,
  social_platforms: socialPlatformsSchema,
  post_languages: postLanguagesSchema,
  target_zones: targetZonesSchema,
  cv_markdown: cvMarkdownSchema,
  stage_criteria: stageCriteriaSchema,
  news_sources: newsSourcesSchema,
  telegram: telegramSchema,
  llm_budget: llmBudgetSchema,
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;
export type SettingValue<K extends SettingKey> = z.output<(typeof SETTING_SCHEMAS)[K]>;
export type SettingsValues = { [K in SettingKey]: SettingValue<K> };

export const SETTING_KEYS = Object.keys(SETTING_SCHEMAS) as SettingKey[];

export const SETTING_LABELS: Record<SettingKey, string> = {
  timezone: "Fuseau horaire",
  sender_identity: "Identité de l'expéditeur",
  vip_list: "Liste VIP",
  notification_rules: "Règles de notification",
  social_platforms: "Plateformes sociales",
  post_languages: "Langue des posts",
  target_zones: "Zones cibles",
  cv_markdown: "CV de référence",
  stage_criteria: "Critères du stage",
  news_sources: "Sources de veille",
  telegram: "Telegram",
  llm_budget: "Budget de l'API",
};

// Le fuseau est fixé (Europe/Paris) : affiché, pas modifiable. La liaison Telegram passe par ses
// propres actions (Connecter, Délier), jamais par l'enregistrement générique.
export const READONLY_SETTING_KEYS: readonly SettingKey[] = ["timezone", "telegram"];

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTING_SCHEMAS, key);
}

export function isEditableSettingKey(key: string): key is SettingKey {
  return isSettingKey(key) && !READONLY_SETTING_KEYS.includes(key);
}

export const SETTING_DEFAULTS: SettingsValues = {
  timezone: TIMEZONE,
  sender_identity: { name: "Grégoire Desparain", email: "", signature: "" },
  vip_list: [],
  notification_rules: { urgent_max_per_day: 3, vip_reply_is_urgent: true, event_unprepared_hours: 2, deadline_hours: 24 },
  social_platforms: ["linkedin"],
  post_languages: { shakeup: "fr", hapaxio: "fr", perso: "en" },
  target_zones: { shakeup: [], hapaxio: ["Hauts-de-France"] },
  cv_markdown: "",
  stage_criteria: { duration_months: 4, year: 2027, start_date: null, countries: ["US", "FR"], notes: "" },
  news_sources: [
    "https://news.ycombinator.com",
    "https://arxiv.org/list/cs.AI/recent",
    "https://www.anthropic.com/news",
    "https://openai.com/news",
    "https://blog.google/technology/ai/",
  ],
  telegram: { chat_id: null, link_code: null, bot_username: null, linked_at: null },
  llm_budget: { monthly_usd: DEFAULT_MONTHLY_BUDGET_USD },
};

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

// Premier message d'erreur lisible, préfixé du chemin pour les listes (« Ligne 2 : … »).
export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Valeur invalide";
  const index = issue.path.find((p) => typeof p === "number");
  return typeof index === "number" ? `Ligne ${index + 1} : ${issue.message}` : issue.message;
}

export function validateSetting<K extends SettingKey>(key: K, value: unknown): ValidationResult<SettingValue<K>> {
  const result = SETTING_SCHEMAS[key].safeParse(value);
  if (!result.success) return { ok: false, error: firstIssue(result.error) };
  return { ok: true, value: result.data as SettingValue<K> };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Lit une valeur stockée. Champ manquant dans un objet : complété par la valeur par défaut.
// Valeur illisible : valeur par défaut, et la clé est signalée comme invalide.
export function parseSetting<K extends SettingKey>(
  key: K,
  raw: Json | undefined,
): { value: SettingValue<K>; valid: boolean } {
  const fallback = SETTING_DEFAULTS[key];
  if (raw === undefined || raw === null) return { value: fallback, valid: true };
  const direct = SETTING_SCHEMAS[key].safeParse(raw);
  if (direct.success) return { value: direct.data as SettingValue<K>, valid: true };
  if (isPlainObject(raw) && isPlainObject(fallback)) {
    const merged = SETTING_SCHEMAS[key].safeParse({ ...fallback, ...raw });
    if (merged.success) return { value: merged.data as SettingValue<K>, valid: true };
  }
  return { value: fallback, valid: false };
}

export function readSettings(rows: Pick<SettingRow, "key" | "value">[]): {
  values: SettingsValues;
  invalid: SettingKey[];
} {
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const invalid: SettingKey[] = [];
  const values = {} as Record<SettingKey, unknown>;
  for (const key of SETTING_KEYS) {
    const { value, valid } = parseSetting(key, byKey.get(key));
    values[key] = value;
    if (!valid) invalid.push(key);
  }
  return { values: values as SettingsValues, invalid };
}

// ---------------------------------------------------------------------------
// Objectifs (goals.target selon le domaine)
// ---------------------------------------------------------------------------

export const WEEKDAYS = [
  { value: "mon", label: "lun" },
  { value: "tue", label: "mar" },
  { value: "wed", label: "mer" },
  { value: "thu", label: "jeu" },
  { value: "fri", label: "ven" },
  { value: "sat", label: "sam" },
  { value: "sun", label: "dim" },
] as const;
export type Weekday = (typeof WEEKDAYS)[number]["value"];
const weekday = z.enum(WEEKDAYS.map((d) => d.value) as [Weekday, ...Weekday[]]);

const optionalAmount = (max: number, label: string) =>
  z
    .number({ error: `${label} : nombre requis` })
    .min(0, { error: `${label} : au moins 0` })
    .max(max, { error: `${label} : ${max} au plus` })
    .nullable();

export const nutritionTargetSchema = z
  .object({
    kcal: optionalAmount(10_000, "Calories"),
    protein_g: optionalAmount(1000, "Protéines"),
    carbs_g: optionalAmount(1000, "Glucides"),
    fat_g: optionalAmount(1000, "Lipides"),
  })
  .refine((t) => Object.values(t).some((v) => v !== null), { error: "Renseigne au moins une valeur" });

export const sportTargetSchema = z.object({
  sessions_per_week: z
    .number({ error: "Séances : nombre requis" })
    .int({ error: "Séances : nombre entier" })
    .min(0, { error: "Séances : au moins 0" })
    .max(14, { error: "Séances : 14 au plus" })
    .nullable(),
  training_days: z.array(weekday).transform((days) => WEEKDAYS.map((d) => d.value).filter((d) => days.includes(d))),
  focus: z.string().trim().max(200, { error: "Axe : 200 caractères au plus" }),
  notes: z.string().max(2000, { error: "Notes : 2000 caractères au plus" }),
});

export const stageTargetSchema = z.object({
  deadline: isoDate.nullable(),
  notes: z.string().max(2000, { error: "Notes : 2000 caractères au plus" }),
});

export const businessTargetSchema = z.object({
  metric: z.string().trim().min(1, { error: "Indicateur requis" }).max(120, { error: "Indicateur : 120 caractères au plus" }),
  value: z.number({ error: "Valeur cible : nombre requis" }),
  deadline: isoDate.nullable(),
});

export const GOAL_TARGET_SCHEMAS = {
  nutrition: nutritionTargetSchema,
  sport: sportTargetSchema,
  stage: stageTargetSchema,
  business: businessTargetSchema,
} as const satisfies Record<GoalDomain, z.ZodType>;

export type GoalTarget<D extends GoalDomain> = z.output<(typeof GOAL_TARGET_SCHEMAS)[D]>;

export const GOAL_TARGET_DEFAULTS: { [D in GoalDomain]: GoalTarget<D> } = {
  nutrition: { kcal: null, protein_g: null, carbs_g: null, fat_g: null },
  sport: { sessions_per_week: null, training_days: [], focus: "", notes: "" },
  stage: { deadline: null, notes: "" },
  business: { metric: "", value: 0, deadline: null },
};

const goalTitle = z.string().trim().min(1, { error: "Titre requis" }).max(120, { error: "Titre : 120 caractères au plus" });

export const goalInputSchema = z.discriminatedUnion("domain", [
  z.object({ domain: z.literal("nutrition"), title: goalTitle, active: z.boolean(), target: nutritionTargetSchema }),
  z.object({ domain: z.literal("sport"), title: goalTitle, active: z.boolean(), target: sportTargetSchema }),
  z.object({ domain: z.literal("stage"), title: goalTitle, active: z.boolean(), target: stageTargetSchema }),
  z.object({ domain: z.literal("business"), title: goalTitle, active: z.boolean(), target: businessTargetSchema }),
]);
export type GoalInput = z.output<typeof goalInputSchema>;

// Lecture d'un objectif existant : cible typée, ou null si la base contient autre chose.
export function parseGoalTarget<D extends GoalDomain>(domain: D, raw: Json): GoalTarget<D> | null {
  const schema = GOAL_TARGET_SCHEMAS[domain];
  const direct = schema.safeParse(raw);
  if (direct.success) return direct.data as GoalTarget<D>;
  if (isPlainObject(raw)) {
    const merged = schema.safeParse({ ...GOAL_TARGET_DEFAULTS[domain], ...raw });
    if (merged.success) return merged.data as GoalTarget<D>;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Paramètres que la spec demande à l'utilisateur (« Risques », paramètres à fournir)
// ---------------------------------------------------------------------------

export type MissingSetting = { id: string; label: string; anchor: string };

export function missingSettings(values: SettingsValues, goals: Pick<GoalRow, "domain" | "active" | "target">[]) {
  const missing: MissingSetting[] = [];
  const active = goals.filter((g) => g.active);
  const sportGoals = active.filter((g) => g.domain === "sport");

  if (!active.some((g) => g.domain === "nutrition")) {
    missing.push({ id: "goal_nutrition", label: "Objectif nutrition", anchor: "objectifs" });
  }
  if (sportGoals.length === 0) {
    missing.push({ id: "goal_sport", label: "Objectif sport", anchor: "objectifs" });
  }
  const hasTrainingDays = sportGoals.some((g) => (parseGoalTarget("sport", g.target)?.training_days.length ?? 0) > 0);
  if (!hasTrainingDays) {
    missing.push({ id: "training_days", label: "Jours d'entraînement", anchor: "objectifs" });
  }
  if (values.sender_identity.email.trim() === "") {
    missing.push({ id: "sender_email", label: "Adresse de l'expéditeur", anchor: "expediteur" });
  }
  if (values.vip_list.length === 0) {
    missing.push({ id: "vip_list", label: "Liste VIP", anchor: "vip" });
  }
  if (values.social_platforms.length === 0) {
    missing.push({ id: "social_platforms", label: "Plateformes sociales", anchor: "reseaux" });
  }
  if (values.target_zones.shakeup.length === 0) {
    missing.push({ id: "zones_shakeup", label: "Zones cibles ShakeUp", anchor: "zones" });
  }
  if (!values.stage_criteria.start_date) {
    missing.push({ id: "stage_dates", label: "Dates du stage", anchor: "stage" });
  }
  if (values.cv_markdown.trim() === "") {
    missing.push({ id: "cv", label: "CV de référence", anchor: "cv" });
  }
  return missing;
}
