import type { Metadata } from "next";
import { TriangleAlertIcon } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import {
  BudgetForm,
  NewsSourcesForm,
  NotificationRulesForm,
  SocialSettingsForm,
  TargetZonesForm,
} from "@/components/settings/agent-forms";
import { SenderIdentityForm, VipListForm } from "@/components/settings/contact-forms";
import { DataSection } from "@/components/settings/data-section";
import { GoalsSection } from "@/components/settings/goals-section";
import { MissingCard } from "@/components/settings/missing-card";
import { SettingsSection } from "@/components/settings/section";
import { CvEditor, StageCriteriaForm } from "@/components/settings/stage-forms";
import { TelegramSection, type TelegramStatus } from "@/components/settings/telegram-section";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth";
import { SETTING_LABELS, missingSettings, readSettings } from "@/lib/settings";
import { isTelegramConfigured, publicUrlProblem, siteUrl } from "@/lib/telegram";
import { linkCodeValid } from "@/lib/telegram-bot";

export const metadata: Metadata = { title: "Réglages" };

const SECTIONS = [
  { id: "objectifs", label: "Objectifs" },
  { id: "expediteur", label: "Expéditeur" },
  { id: "vip", label: "VIP" },
  { id: "notifications", label: "Notifications" },
  { id: "reseaux", label: "Réseaux" },
  { id: "zones", label: "Zones" },
  { id: "stage", label: "Stage" },
  { id: "cv", label: "CV" },
  { id: "veille", label: "Veille" },
  { id: "telegram", label: "Telegram" },
  { id: "donnees", label: "Données" },
];

export default async function SettingsPage() {
  const { supabase } = await requireUser();
  const [settingsRes, goalsRes, pushRes] = await Promise.all([
    supabase.from("settings").select("key, value, updated_at"),
    supabase.from("goals").select("id, domain, title, target, active, created_at").order("created_at"),
    supabase.rpc("push_configured"),
  ]);

  const { values, invalid } = readSettings(settingsRes.data ?? []);
  const goals = goalsRes.data ?? [];
  const missing = missingSettings(values, goals);
  const loadError = settingsRes.error ?? goalsRes.error;

  const telegram = values.telegram;
  const telegramUpdatedAt = settingsRes.data?.find((r) => r.key === "telegram")?.updated_at ?? null;
  const telegramStatus: TelegramStatus = {
    botConfigured: isTelegramConfigured(),
    pushConfigured: pushRes.data === true,
    urlProblem: publicUrlProblem(siteUrl()),
    botUsername: telegram.bot_username,
    linked: telegram.chat_id !== null,
    linkedAt: telegram.linked_at,
    pendingLink:
      telegram.link_code && telegram.bot_username && linkCodeValid(telegramUpdatedAt)
        ? `https://t.me/${telegram.bot_username}?start=${telegram.link_code}`
        : null,
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Réglages" description="Tout ce qui est ici est lu par les agents à chaque exécution." />

      {loadError && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>Lecture impossible</AlertTitle>
          <AlertDescription>{loadError.message}</AlertDescription>
        </Alert>
      )}

      {invalid.length > 0 && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>Valeurs illisibles</AlertTitle>
          <AlertDescription>
            {invalid.map((k) => SETTING_LABELS[k]).join(", ")} : la valeur enregistrée n&apos;a pas le format attendu. Les valeurs par défaut sont
            affichées ; enregistre la section pour corriger.
          </AlertDescription>
        </Alert>
      )}

      <MissingCard missing={missing} />

      <nav aria-label="Sections" className="flex flex-wrap gap-1.5">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {s.label}
          </a>
        ))}
      </nav>

      <div className="space-y-6">
        <SettingsSection
          id="objectifs"
          title="Objectifs"
          description="Fixés par toi, jamais par un agent. Nutrition et sport servent aux bilans de santé."
        >
          <GoalsSection goals={goals} />
        </SettingsSection>

        <SettingsSection
          id="expediteur"
          title="Identité de l'expéditeur"
          description="Utilisée dans les brouillons de mails (leads, stage). Aucun mail ne part sans ta validation."
        >
          <SenderIdentityForm value={values.sender_identity} />
        </SettingsSection>

        <SettingsSection
          id="vip"
          title="Liste VIP"
          description="Jarvis surveille les réponses de ces contacts."
        >
          <VipListForm value={values.vip_list} />
        </SettingsSection>

        <SettingsSection
          id="budget"
          title="Budget de l'API Claude"
          description="Les agents tournent sur ta clé API, facturée à l'usage. Choix du modèle de chaque agent dans /agents."
        >
          <BudgetForm value={values.llm_budget} />
        </SettingsSection>

        <SettingsSection
          id="notifications"
          title="Règles de notification"
          description="Seules les urgences déclenchent une alerte immédiate."
        >
          <NotificationRulesForm value={values.notification_rules} />
        </SettingsSection>

        <SettingsSection id="reseaux" title="Réseaux sociaux" description="Plateformes et langue de chaque fil.">
          <SocialSettingsForm platforms={values.social_platforms} languages={values.post_languages} />
        </SettingsSection>

        <SettingsSection id="zones" title="Zones cibles" description="Où l'agent Leads cherche des prospects.">
          <TargetZonesForm value={values.target_zones} />
        </SettingsSection>

        <SettingsSection
          id="stage"
          title="Stage"
          description="Critères lus par l'agent Stage pour filtrer et noter les offres."
        >
          <StageCriteriaForm value={values.stage_criteria} />
        </SettingsSection>

        <SettingsSection
          id="cv"
          title="CV de référence"
          description="En Markdown. L'agent Stage n'utilise que les faits présents ici."
        >
          <CvEditor value={values.cv_markdown} />
        </SettingsSection>

        <SettingsSection id="veille" title="Sources de veille" description="Pages lues chaque matin par l'agent de veille.">
          <NewsSourcesForm value={values.news_sources} />
        </SettingsSection>

        <SettingsSection
          id="telegram"
          title="Telegram"
          description="Un bot personnel pour recevoir les alertes et parler à tes agents depuis ton téléphone."
        >
          <TelegramSection status={telegramStatus} />
        </SettingsSection>

        <SettingsSection id="fuseau" title="Fuseau horaire">
          <p className="text-sm">
            {values.timezone}{" "}
            <span className="text-muted-foreground">— fixe : horaires des agents et dates affichées.</span>
          </p>
        </SettingsSection>

        <SettingsSection id="donnees" title="Mes données">
          <DataSection />
        </SettingsSection>
      </div>
    </div>
  );
}
