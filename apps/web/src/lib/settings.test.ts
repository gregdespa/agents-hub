import { describe, expect, it } from "vitest";
import {
  GOAL_TARGET_DEFAULTS,
  SETTING_DEFAULTS,
  SETTING_KEYS,
  goalInputSchema,
  isEditableSettingKey,
  missingSettings,
  parseGoalTarget,
  parseSetting,
  readSettings,
  validateSetting,
} from "./settings";

describe("valeurs par défaut", () => {
  it("chaque valeur par défaut passe son schéma", () => {
    for (const key of SETTING_KEYS) {
      expect(validateSetting(key, SETTING_DEFAULTS[key]).ok, key).toBe(true);
    }
  });

  it("chaque cible d'objectif par défaut a la forme attendue", () => {
    expect(parseGoalTarget("sport", GOAL_TARGET_DEFAULTS.sport)).toEqual(GOAL_TARGET_DEFAULTS.sport);
    expect(parseGoalTarget("stage", GOAL_TARGET_DEFAULTS.stage)).toEqual(GOAL_TARGET_DEFAULTS.stage);
  });

  it("le fuseau n'est pas modifiable", () => {
    expect(isEditableSettingKey("timezone")).toBe(false);
    expect(isEditableSettingKey("vip_list")).toBe(true);
    expect(isEditableSettingKey("inconnue")).toBe(false);
  });
});

describe("sender_identity", () => {
  it("accepte une adresse vide ou valide", () => {
    expect(validateSetting("sender_identity", { name: "G", email: "", signature: "" }).ok).toBe(true);
    expect(validateSetting("sender_identity", { name: "G", email: "g@exemple.fr", signature: "—" }).ok).toBe(true);
  });

  it("refuse une adresse invalide", () => {
    const r = validateSetting("sender_identity", { name: "G", email: "pas-une-adresse", signature: "" });
    expect(r).toEqual({ ok: false, error: "Adresse e-mail invalide" });
  });
});

describe("vip_list", () => {
  it("accepte une liste de contacts", () => {
    const r = validateSetting("vip_list", [{ name: "Associé", email: "a@shakeup.fr" }]);
    expect(r.ok).toBe(true);
  });

  it("indique la ligne fautive", () => {
    const r = validateSetting("vip_list", [
      { name: "A", email: "a@x.fr" },
      { name: "B", email: "b" },
    ]);
    expect(r).toEqual({ ok: false, error: "Ligne 2 : Adresse e-mail invalide" });
  });

  it("refuse les doublons, sans tenir compte de la casse", () => {
    const r = validateSetting("vip_list", [
      { name: "A", email: "a@x.fr" },
      { name: "A bis", email: "A@X.fr" },
    ]);
    expect(r.ok).toBe(false);
  });
});

describe("notification_rules", () => {
  it("refuse un plafond d'urgences négatif ou décimal", () => {
    const base = SETTING_DEFAULTS.notification_rules;
    expect(validateSetting("notification_rules", { ...base, urgent_max_per_day: -1 }).ok).toBe(false);
    expect(validateSetting("notification_rules", { ...base, urgent_max_per_day: 1.5 }).ok).toBe(false);
    expect(validateSetting("notification_rules", { ...base, urgent_max_per_day: 5 }).ok).toBe(true);
  });
});

describe("social_platforms et post_languages", () => {
  it("normalise et dédoublonne les plateformes", () => {
    const r = validateSetting("social_platforms", [" LinkedIn ", "linkedin", "x"]);
    expect(r).toEqual({ ok: true, value: ["linkedin", "x"] });
  });

  it("refuse une plateforme avec espaces", () => {
    expect(validateSetting("social_platforms", ["linked in"]).ok).toBe(false);
  });

  it("n'accepte que fr ou en", () => {
    expect(validateSetting("post_languages", { shakeup: "fr", hapaxio: "en", perso: "en" }).ok).toBe(true);
    expect(validateSetting("post_languages", { shakeup: "de", hapaxio: "fr", perso: "en" }).ok).toBe(false);
  });
});

describe("target_zones, stage_criteria, news_sources, cv_markdown", () => {
  it("dédoublonne les zones et refuse une zone vide", () => {
    expect(validateSetting("target_zones", { shakeup: ["Lille", "lille"], hapaxio: [] })).toEqual({
      ok: true,
      value: { shakeup: ["Lille"], hapaxio: [] },
    });
    expect(validateSetting("target_zones", { shakeup: ["  "], hapaxio: [] }).ok).toBe(false);
  });

  it("valide les critères du stage", () => {
    const base = SETTING_DEFAULTS.stage_criteria;
    expect(validateSetting("stage_criteria", { ...base, start_date: "2027-04-01" }).ok).toBe(true);
    expect(validateSetting("stage_criteria", { ...base, start_date: "01/04/2027" }).ok).toBe(false);
    expect(validateSetting("stage_criteria", { ...base, duration_months: 0 }).ok).toBe(false);
  });

  it("n'accepte que des URL http ou https", () => {
    expect(validateSetting("news_sources", ["https://news.ycombinator.com"]).ok).toBe(true);
    expect(validateSetting("news_sources", ["ftp://exemple.fr"]).ok).toBe(false);
    expect(validateSetting("news_sources", ["pas une url"]).ok).toBe(false);
  });

  it("accepte un CV vide", () => {
    expect(validateSetting("cv_markdown", "").ok).toBe(true);
  });
});

describe("lecture des réglages stockés", () => {
  it("complète un objet partiel avec les valeurs par défaut", () => {
    const r = parseSetting("notification_rules", { urgent_max_per_day: 5 });
    expect(r.valid).toBe(true);
    expect(r.value).toEqual({ ...SETTING_DEFAULTS.notification_rules, urgent_max_per_day: 5 });
  });

  it("revient à la valeur par défaut et signale une valeur illisible", () => {
    const { values, invalid } = readSettings([
      { key: "vip_list", value: "n'importe quoi" },
      { key: "cv_markdown", value: "# CV" },
    ]);
    expect(values.vip_list).toEqual([]);
    expect(values.cv_markdown).toBe("# CV");
    expect(values.social_platforms).toEqual(["linkedin"]);
    expect(invalid).toEqual(["vip_list"]);
  });
});

describe("objectifs", () => {
  it("valide un objectif nutrition et exige au moins une valeur", () => {
    const ok = goalInputSchema.safeParse({
      domain: "nutrition",
      title: "Sèche",
      active: true,
      target: { kcal: 2200, protein_g: 150, carbs_g: null, fat_g: null },
    });
    expect(ok.success).toBe(true);
    const empty = goalInputSchema.safeParse({
      domain: "nutrition",
      title: "Vide",
      active: true,
      target: GOAL_TARGET_DEFAULTS.nutrition,
    });
    expect(empty.success).toBe(false);
  });

  it("trie les jours d'entraînement et refuse un jour inconnu", () => {
    const r = goalInputSchema.safeParse({
      domain: "sport",
      title: "Force",
      active: true,
      target: { sessions_per_week: 3, training_days: ["fri", "mon", "wed"], focus: "force", notes: "" },
    });
    expect(r.success && r.data.domain === "sport" && r.data.target.training_days).toEqual(["mon", "wed", "fri"]);
    const bad = goalInputSchema.safeParse({
      domain: "sport",
      title: "Force",
      active: true,
      target: { sessions_per_week: 3, training_days: ["lundi"], focus: "", notes: "" },
    });
    expect(bad.success).toBe(false);
  });

  it("exige un indicateur pour un objectif business", () => {
    const r = goalInputSchema.safeParse({
      domain: "business",
      title: "CA",
      active: true,
      target: { metric: "", value: 10, deadline: null },
    });
    expect(r.success).toBe(false);
  });

  it("lit une cible stockée incomplète, ou renvoie null si elle est illisible", () => {
    expect(parseGoalTarget("stage", { deadline: "2027-01-15" })).toEqual({ deadline: "2027-01-15", notes: "" });
    expect(parseGoalTarget("business", "texte")).toBeNull();
  });
});

describe("paramètres à compléter", () => {
  it("liste tout au premier lancement", () => {
    const ids = missingSettings(SETTING_DEFAULTS, []).map((m) => m.id);
    expect(ids).toEqual([
      "goal_nutrition",
      "goal_sport",
      "training_days",
      "sender_email",
      "vip_list",
      "zones_shakeup",
      "stage_dates",
      "cv",
    ]);
  });

  it("ne liste plus rien une fois tout renseigné", () => {
    const values = {
      ...SETTING_DEFAULTS,
      sender_identity: { name: "G", email: "g@exemple.fr", signature: "" },
      vip_list: [{ name: "A", email: "a@x.fr" }],
      target_zones: { shakeup: ["Lille"], hapaxio: [] },
      stage_criteria: { ...SETTING_DEFAULTS.stage_criteria, start_date: "2027-04-01" },
      cv_markdown: "# CV",
    };
    const goals = [
      { domain: "nutrition" as const, active: true, target: { kcal: 2200 } },
      {
        domain: "sport" as const,
        active: true,
        target: { sessions_per_week: 3, training_days: ["mon"], focus: "", notes: "" },
      },
    ];
    expect(missingSettings(values, goals)).toEqual([]);
  });

  it("ignore les objectifs inactifs", () => {
    const goals = [{ domain: "nutrition" as const, active: false, target: { kcal: 2000 } }];
    expect(missingSettings(SETTING_DEFAULTS, goals).some((m) => m.id === "goal_nutrition")).toBe(true);
  });
});

describe("telegram", () => {
  it("n'est pas modifiable par l'enregistrement générique", () => {
    expect(isEditableSettingKey("telegram")).toBe(false);
  });

  it("accepte un compte lié ou un code en attente, refuse un code mal formé", () => {
    expect(
      validateSetting("telegram", {
        chat_id: 123456789,
        link_code: null,
        bot_username: "hapaxio_bot",
        linked_at: "2026-10-21T10:00:00.000Z",
      }).ok,
    ).toBe(true);
    expect(
      validateSetting("telegram", { chat_id: null, link_code: "a".repeat(32), bot_username: null, linked_at: null }).ok,
    ).toBe(true);
    expect(
      validateSetting("telegram", { chat_id: null, link_code: "court", bot_username: null, linked_at: null }).ok,
    ).toBe(false);
  });

  it("absent en base : non lié", () => {
    expect(readSettings([]).values.telegram).toEqual({ chat_id: null, link_code: null, bot_username: null, linked_at: null });
  });
});
