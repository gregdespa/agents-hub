import type { Metadata } from "next";
import { TriangleAlertIcon } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { NewsSourcesForm, NotificationRulesForm, SocialSettingsForm, TargetZonesForm } from "@/components/settings/agent-forms";
import { SenderIdentityForm, VipListForm } from "@/components/settings/contact-forms";
import { DataSection } from "@/components/settings/data-section";
import { GoalsSection } from "@/components/settings/goals-section";
import { MissingCard } from "@/components/settings/missing-card";
import { SettingsSection } from "@/components/settings/section";
import { CvEditor, StageCriteriaForm } from "@/components/settings/stage-forms";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth";
import { SETTING_LABELS, missingSettings, readSettings } from "@/lib/settings";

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
  { id: "donnees", label: "Données" },
];

export default async function SettingsPage() {
  const { supabase } = await requireUser();
  const [settingsRes, goalsRes] = await Promise.all([
    supabase.from("settings").select("key, value"),
    supabase.from("goals").select("id, domain, title, target, active, created_at").order("created_at"),
  ]);

  const { values, invalid } = readSettings(settingsRes.data ?? []);
  const goals = goalsRes.data ?? [];
  const missing = missingSettings(values, goals);
  const loadError = settingsRes.error ?? goalsRes.error;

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
