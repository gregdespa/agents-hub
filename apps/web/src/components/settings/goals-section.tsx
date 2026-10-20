"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { GOAL_DOMAIN_LABELS } from "@hapaxio/shared/constants";
import type { GoalDomain, GoalRow } from "@hapaxio/shared/database";
import { createGoal, deleteGoal, setGoalActive, updateGoal } from "@/app/(app)/settings/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatDate } from "@/lib/format";
import {
  GOAL_TARGET_DEFAULTS,
  WEEKDAYS,
  firstIssue,
  goalInputSchema,
  parseGoalTarget,
  type GoalTarget,
  type Weekday,
} from "@/lib/settings";
import { Field } from "./section";
import { numberToInput, toNumberOrNull } from "./use-settings-saver";

type Goal = Pick<GoalRow, "id" | "domain" | "title" | "target" | "active" | "created_at">;
const DOMAINS = Object.keys(GOAL_DOMAIN_LABELS) as GoalDomain[];

// ---------------------------------------------------------------------------
// Résumé lisible d'une cible
// ---------------------------------------------------------------------------

function dayLabels(days: Weekday[]) {
  return WEEKDAYS.filter((d) => days.includes(d.value))
    .map((d) => d.label)
    .join(", ");
}

function summarize(goal: Goal): string {
  switch (goal.domain) {
    case "nutrition": {
      const t = parseGoalTarget("nutrition", goal.target);
      if (!t) return "Cible illisible";
      const parts = [
        t.kcal !== null && `${t.kcal} kcal`,
        t.protein_g !== null && `P ${t.protein_g} g`,
        t.carbs_g !== null && `G ${t.carbs_g} g`,
        t.fat_g !== null && `L ${t.fat_g} g`,
      ];
      return parts.filter(Boolean).join(" · ");
    }
    case "sport": {
      const t = parseGoalTarget("sport", goal.target);
      if (!t) return "Cible illisible";
      const parts = [
        t.sessions_per_week !== null && `${t.sessions_per_week} séance${t.sessions_per_week > 1 ? "s" : ""}/sem.`,
        t.training_days.length > 0 ? dayLabels(t.training_days) : "jours d'entraînement à préciser",
        t.focus,
      ];
      return parts.filter(Boolean).join(" · ");
    }
    case "stage": {
      const t = parseGoalTarget("stage", goal.target);
      if (!t) return "Cible illisible";
      return [t.deadline && `échéance ${formatDate(t.deadline, { year: "numeric" })}`, t.notes]
        .filter(Boolean)
        .join(" · ");
    }
    case "business": {
      const t = parseGoalTarget("business", goal.target);
      if (!t) return "Cible illisible";
      return [`${t.metric} : ${t.value.toLocaleString("fr-FR")}`, t.deadline && `avant le ${formatDate(t.deadline, { year: "numeric" })}`]
        .filter(Boolean)
        .join(" · ");
    }
  }
}

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

export function GoalsSection({ goals }: { goals: Goal[] }) {
  const [editing, setEditing] = useState<Goal | "new" | null>(null);

  return (
    <>
      {goals.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Aucun objectif. Les agents n&apos;en inventent jamais : sans objectif nutrition ou sport, ils ne peuvent pas
          comparer tes repas et tes séances.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {goals.map((goal) => (
            <GoalItem key={goal.id} goal={goal} onEdit={() => setEditing(goal)} />
          ))}
        </ul>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => setEditing("new")}>
        <PlusIcon />
        Ajouter un objectif
      </Button>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && (
          <GoalDialogContent
            key={editing === "new" ? "new" : editing.id}
            goal={editing === "new" ? null : editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Dialog>
    </>
  );
}

function GoalItem({ goal, onEdit }: { goal: Goal; onEdit: () => void }) {
  const [pending, startTransition] = useTransition();

  function toggle(active: boolean) {
    startTransition(async () => {
      const res = await setGoalActive(goal.id, active);
      if (!res.ok) toast.error(res.error);
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await deleteGoal(goal.id);
      if (res.ok) toast.success("Objectif supprimé");
      else toast.error(res.error);
    });
  }

  return (
    <li className="flex items-start gap-3 p-3">
      <div className={goal.active ? "min-w-0 flex-1 space-y-1" : "min-w-0 flex-1 space-y-1 opacity-60"}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{GOAL_DOMAIN_LABELS[goal.domain]}</Badge>
          <span className="font-medium break-words">{goal.title}</span>
          {!goal.active && <span className="text-xs text-muted-foreground">inactif</span>}
        </div>
        <p className="text-sm break-words text-muted-foreground">{summarize(goal) || "Aucune cible"}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {pending && <Loader2Icon className="size-4 animate-spin text-muted-foreground" />}
        <Switch
          checked={goal.active}
          disabled={pending}
          onCheckedChange={toggle}
          aria-label={goal.active ? "Désactiver l'objectif" : "Activer l'objectif"}
        />
        <Button type="button" variant="ghost" size="icon" aria-label="Modifier l'objectif" onClick={onEdit}>
          <PencilIcon />
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Supprimer l'objectif" disabled={pending}>
              <Trash2Icon />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer cet objectif ?</AlertDialogTitle>
              <AlertDialogDescription>
                « {goal.title} » ne sera plus lu par les agents. Pour le mettre de côté sans le perdre, désactive-le.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={remove}>
                Supprimer
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Formulaire (ajout et modification)
// ---------------------------------------------------------------------------

type Draft = {
  domain: GoalDomain;
  title: string;
  active: boolean;
  nutrition: { kcal: string; protein_g: string; carbs_g: string; fat_g: string };
  sport: { sessions_per_week: string; training_days: Weekday[]; focus: string; notes: string };
  stage: { deadline: string; notes: string };
  business: { metric: string; value: string; deadline: string };
};

function initialDraft(goal: Goal | null): { draft: Draft; unreadable: boolean } {
  const n: GoalTarget<"nutrition"> =
    (goal?.domain === "nutrition" && parseGoalTarget("nutrition", goal.target)) || GOAL_TARGET_DEFAULTS.nutrition;
  const s: GoalTarget<"sport"> =
    (goal?.domain === "sport" && parseGoalTarget("sport", goal.target)) || GOAL_TARGET_DEFAULTS.sport;
  const st: GoalTarget<"stage"> =
    (goal?.domain === "stage" && parseGoalTarget("stage", goal.target)) || GOAL_TARGET_DEFAULTS.stage;
  const b: GoalTarget<"business"> =
    (goal?.domain === "business" && parseGoalTarget("business", goal.target)) || GOAL_TARGET_DEFAULTS.business;
  return {
    unreadable: goal !== null && parseGoalTarget(goal.domain, goal.target) === null,
    draft: {
      domain: goal?.domain ?? "nutrition",
      title: goal?.title ?? "",
      active: goal?.active ?? true,
      nutrition: {
        kcal: numberToInput(n.kcal),
        protein_g: numberToInput(n.protein_g),
        carbs_g: numberToInput(n.carbs_g),
        fat_g: numberToInput(n.fat_g),
      },
      sport: {
        sessions_per_week: numberToInput(s.sessions_per_week),
        training_days: s.training_days,
        focus: s.focus,
        notes: s.notes,
      },
      stage: { deadline: st.deadline ?? "", notes: st.notes },
      business: { metric: b.metric, value: goal?.domain === "business" ? numberToInput(b.value) : "", deadline: b.deadline ?? "" },
    },
  };
}

function toInput(d: Draft) {
  const base = { domain: d.domain, title: d.title, active: d.active };
  switch (d.domain) {
    case "nutrition":
      return {
        ...base,
        target: {
          kcal: toNumberOrNull(d.nutrition.kcal),
          protein_g: toNumberOrNull(d.nutrition.protein_g),
          carbs_g: toNumberOrNull(d.nutrition.carbs_g),
          fat_g: toNumberOrNull(d.nutrition.fat_g),
        },
      };
    case "sport":
      return {
        ...base,
        target: {
          sessions_per_week: toNumberOrNull(d.sport.sessions_per_week),
          training_days: d.sport.training_days,
          focus: d.sport.focus,
          notes: d.sport.notes,
        },
      };
    case "stage":
      return { ...base, target: { deadline: d.stage.deadline || null, notes: d.stage.notes } };
    case "business":
      return {
        ...base,
        target: { metric: d.business.metric, value: toNumberOrNull(d.business.value), deadline: d.business.deadline || null },
      };
  }
}

function GoalDialogContent({ goal, onDone }: { goal: Goal | null; onDone: () => void }) {
  const [{ draft: start, unreadable }] = useState(() => initialDraft(goal));
  const [d, setD] = useState<Draft>(start);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    const parsed = goalInputSchema.safeParse(toInput(d));
    if (!parsed.success) {
      setError(firstIssue(parsed.error));
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = goal ? await updateGoal(goal.id, parsed.data) : await createGoal(parsed.data);
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(goal ? "Objectif modifié" : "Objectif ajouté");
      onDone();
    });
  }

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    placeholder?: string,
  ) => (
    <Field label={label} htmlFor={id}>
      <Input id={id} inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{goal ? "Modifier l'objectif" : "Nouvel objectif"}</DialogTitle>
        <DialogDescription>Lu par les agents à chaque exécution. Laisse vide ce que tu ne veux pas fixer.</DialogDescription>
      </DialogHeader>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {unreadable && (
          <p className="rounded-lg border border-destructive/40 p-2 text-xs text-destructive">
            La cible enregistrée n&apos;a pas le format attendu. Elle sera remplacée à l&apos;enregistrement.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Field label="Domaine" htmlFor="goal-domain">
            <Select value={d.domain} onValueChange={(v) => setD({ ...d, domain: v as GoalDomain })}>
              <SelectTrigger id="goal-domain" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DOMAINS.map((domain) => (
                  <SelectItem key={domain} value={domain}>
                    {GOAL_DOMAIN_LABELS[domain]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Titre" htmlFor="goal-title">
            <Input
              id="goal-title"
              value={d.title}
              placeholder="Prise de masse, CA ShakeUp…"
              onChange={(e) => setD({ ...d, title: e.target.value })}
            />
          </Field>
        </div>

        {d.domain === "nutrition" && (
          <div className="grid grid-cols-2 gap-3">
            {numberField("goal-kcal", "Calories (kcal/j)", d.nutrition.kcal, (v) => setD({ ...d, nutrition: { ...d.nutrition, kcal: v } }), "2200")}
            {numberField("goal-protein", "Protéines (g/j)", d.nutrition.protein_g, (v) => setD({ ...d, nutrition: { ...d.nutrition, protein_g: v } }))}
            {numberField("goal-carbs", "Glucides (g/j)", d.nutrition.carbs_g, (v) => setD({ ...d, nutrition: { ...d.nutrition, carbs_g: v } }))}
            {numberField("goal-fat", "Lipides (g/j)", d.nutrition.fat_g, (v) => setD({ ...d, nutrition: { ...d.nutrition, fat_g: v } }))}
          </div>
        )}

        {d.domain === "sport" && (
          <>
            {numberField("goal-sessions", "Séances par semaine", d.sport.sessions_per_week, (v) => setD({ ...d, sport: { ...d.sport, sessions_per_week: v } }), "3")}
            <div className="space-y-1.5">
              <Label>Jours d&apos;entraînement</Label>
              <ToggleGroup
                type="multiple"
                variant="outline"
                size="sm"
                spacing={1}
                className="w-full flex-wrap justify-start"
                value={d.sport.training_days}
                onValueChange={(days) => setD({ ...d, sport: { ...d.sport, training_days: days as Weekday[] } })}
              >
                {WEEKDAYS.map((day) => (
                  <ToggleGroupItem key={day.value} value={day.value} className="min-w-10">
                    {day.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <Field label="Axe principal" htmlFor="goal-focus">
              <Input
                id="goal-focus"
                value={d.sport.focus}
                placeholder="Force, endurance, perte de poids…"
                onChange={(e) => setD({ ...d, sport: { ...d.sport, focus: e.target.value } })}
              />
            </Field>
            <Field label="Notes" htmlFor="goal-sport-notes">
              <Textarea
                id="goal-sport-notes"
                rows={3}
                value={d.sport.notes}
                placeholder="Blessures, matériel disponible…"
                onChange={(e) => setD({ ...d, sport: { ...d.sport, notes: e.target.value } })}
              />
            </Field>
          </>
        )}

        {d.domain === "stage" && (
          <>
            <Field label="Échéance" htmlFor="goal-stage-deadline">
              <Input
                id="goal-stage-deadline"
                type="date"
                value={d.stage.deadline}
                onChange={(e) => setD({ ...d, stage: { ...d.stage, deadline: e.target.value } })}
              />
            </Field>
            <Field label="Notes" htmlFor="goal-stage-notes">
              <Textarea
                id="goal-stage-notes"
                rows={3}
                value={d.stage.notes}
                placeholder="Nombre de candidatures, entreprises visées…"
                onChange={(e) => setD({ ...d, stage: { ...d.stage, notes: e.target.value } })}
              />
            </Field>
          </>
        )}

        {d.domain === "business" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Indicateur" htmlFor="goal-metric" className="sm:col-span-2">
              <Input
                id="goal-metric"
                value={d.business.metric}
                placeholder="Clients signés ShakeUp"
                onChange={(e) => setD({ ...d, business: { ...d.business, metric: e.target.value } })}
              />
            </Field>
            {numberField("goal-value", "Valeur cible", d.business.value, (v) => setD({ ...d, business: { ...d.business, value: v } }), "10")}
            <Field label="Échéance" htmlFor="goal-business-deadline">
              <Input
                id="goal-business-deadline"
                type="date"
                value={d.business.deadline}
                onChange={(e) => setD({ ...d, business: { ...d.business, deadline: e.target.value } })}
              />
            </Field>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
          <Label htmlFor="goal-active" className="font-normal">
            Actif (lu par les agents)
          </Label>
          <Switch id="goal-active" checked={d.active} onCheckedChange={(active) => setD({ ...d, active })} />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
            Annuler
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />}
            Enregistrer
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
