"use client";

import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { POST_PROJECT_LABELS } from "@hapaxio/shared/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LANGUAGE_LABELS, SOCIAL_PLATFORM_LABELS, platformLabel, type SettingValue } from "@/lib/settings";
import { Field, SaveBar } from "./section";
import { TagInput } from "./tag-input";
import { numberToInput, sameJson, toNumberOrNull, useSettingsSaver } from "./use-settings-saver";

type Rules = SettingValue<"notification_rules">;
type Budget = SettingValue<"llm_budget">;
type Languages = SettingValue<"post_languages">;
type Zones = SettingValue<"target_zones">;

// ---------------------------------------------------------------------------

export function BudgetForm({ value }: { value: Budget }) {
  const initial = numberToInput(value.monthly_usd);
  const [amount, setAmount] = useState(initial);
  const { save, pending, error } = useSettingsSaver();

  return (
    <>
      <Field
        label="Budget mensuel (dollars)"
        htmlFor="llm-budget"
        hint="Estimation d'après les tarifs publics. Une fois atteint, plus aucun agent n'est lancé avant le 1er du mois suivant."
      >
        <Input
          id="llm-budget"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="max-w-40"
        />
      </Field>
      <SaveBar
        dirty={amount !== initial}
        pending={pending}
        error={error}
        onReset={() => setAmount(initial)}
        onSave={() => save([{ key: "llm_budget", value: { monthly_usd: toNumberOrNull(amount) } }])}
      />
    </>
  );
}

// ---------------------------------------------------------------------------

export function NotificationRulesForm({ value }: { value: Rules }) {
  const initial = {
    urgent_max_per_day: numberToInput(value.urgent_max_per_day),
    event_unprepared_hours: numberToInput(value.event_unprepared_hours),
    deadline_hours: numberToInput(value.deadline_hours),
    vip_reply_is_urgent: value.vip_reply_is_urgent,
  };
  const [form, setForm] = useState(initial);
  const { save, pending, error } = useSettingsSaver();
  const dirty = !sameJson(form, initial);

  const numbers = [
    { key: "urgent_max_per_day", label: "Urgences par jour, au plus", hint: "Au-delà, l'alerte passe dans le briefing." },
    { key: "event_unprepared_hours", label: "Événement non préparé (h)", hint: "Alerte si un rendez-vous approche sans préparation." },
    { key: "deadline_hours", label: "Échéance proche (h)", hint: "Alerte avant une échéance non tenue." },
  ] as const;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {numbers.map((n) => (
          <Field key={n.key} label={n.label} htmlFor={`rules-${n.key}`} hint={n.hint}>
            <Input
              id={`rules-${n.key}`}
              inputMode="numeric"
              value={form[n.key]}
              onChange={(e) => setForm({ ...form, [n.key]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
        <Label htmlFor="rules-vip" className="leading-snug font-normal">
          Une réponse d&apos;un contact VIP est une urgence
        </Label>
        <Switch
          id="rules-vip"
          checked={form.vip_reply_is_urgent}
          onCheckedChange={(checked) => setForm({ ...form, vip_reply_is_urgent: checked })}
        />
      </div>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setForm(initial)}
        onSave={() =>
          save([
            {
              key: "notification_rules",
              value: {
                urgent_max_per_day: toNumberOrNull(form.urgent_max_per_day),
                event_unprepared_hours: toNumberOrNull(form.event_unprepared_hours),
                deadline_hours: toNumberOrNull(form.deadline_hours),
                vip_reply_is_urgent: form.vip_reply_is_urgent,
              },
            },
          ])
        }
      />
    </>
  );
}

// ---------------------------------------------------------------------------

export function SocialSettingsForm({ platforms, languages }: { platforms: string[]; languages: Languages }) {
  const initial = { platforms, languages };
  const [form, setForm] = useState(initial);
  const { save, pending, error } = useSettingsSaver();
  const dirty = !sameJson(form, initial);

  // Plateformes connues, puis celles ajoutées à la main.
  const options = [...Object.keys(SOCIAL_PLATFORM_LABELS), ...form.platforms.filter((p) => !SOCIAL_PLATFORM_LABELS[p])];

  return (
    <>
      <Field label="Plateformes" hint="L'agent ne prépare des posts que pour ces plateformes. Rien n'est publié automatiquement.">
        <ToggleGroup
          type="multiple"
          variant="outline"
          size="sm"
          className="w-full flex-wrap justify-start"
          value={form.platforms}
          onValueChange={(next) =>
            // Garde l'ordre des options (LinkedIn en premier).
            setForm({ ...form, platforms: options.filter((o) => next.includes(o)) })
          }
        >
          {options.map((p) => (
            <ToggleGroupItem key={p} value={p} aria-label={platformLabel(p)}>
              {platformLabel(p)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field label="Autre plateforme" htmlFor="platform-other">
        <TagInput
          id="platform-other"
          value={[]}
          emptyLabel=""
          placeholder="mastodon"
          transform={(s) => s.toLowerCase()}
          onChange={(added) =>
            setForm({ ...form, platforms: [...form.platforms, ...added.filter((a) => !form.platforms.includes(a))] })
          }
        />
      </Field>
      <div className="space-y-2">
        <p className="text-sm font-medium">Langue des posts par fil</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {(Object.keys(POST_PROJECT_LABELS) as (keyof Languages)[]).map((project) => (
            <Field key={project} label={POST_PROJECT_LABELS[project]} htmlFor={`lang-${project}`}>
              <Select
                value={form.languages[project]}
                onValueChange={(v) =>
                  setForm({ ...form, languages: { ...form.languages, [project]: v as Languages[typeof project] } })
                }
              >
                <SelectTrigger id={`lang-${project}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(LANGUAGE_LABELS) as (keyof typeof LANGUAGE_LABELS)[]).map((l) => (
                    <SelectItem key={l} value={l}>
                      {LANGUAGE_LABELS[l]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ))}
        </div>
      </div>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setForm(initial)}
        onSave={() =>
          save(
            [
              { key: "social_platforms", value: form.platforms },
              { key: "post_languages", value: form.languages },
            ],
            ([p, l]) => setForm({ platforms: p as string[], languages: l as Languages }),
          )
        }
      />
    </>
  );
}

// ---------------------------------------------------------------------------

export function TargetZonesForm({ value }: { value: Zones }) {
  const [form, setForm] = useState<Zones>(value);
  const { save, pending, error } = useSettingsSaver();
  const dirty = !sameJson(form, value);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ShakeUp" htmlFor="zones-shakeup" hint="Villes, régions ou pays.">
          <TagInput
            id="zones-shakeup"
            value={form.shakeup}
            placeholder="Lille, Paris…"
            emptyLabel="Aucune zone : à compléter"
            onChange={(shakeup) => setForm({ ...form, shakeup })}
          />
        </Field>
        <Field label="hapaxio" htmlFor="zones-hapaxio">
          <TagInput
            id="zones-hapaxio"
            value={form.hapaxio}
            placeholder="Hauts-de-France…"
            emptyLabel="Aucune zone"
            onChange={(hapaxio) => setForm({ ...form, hapaxio })}
          />
        </Field>
      </div>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setForm(value)}
        onSave={() => save([{ key: "target_zones", value: form }], ([v]) => setForm(v as Zones))}
      />
    </>
  );
}

// ---------------------------------------------------------------------------

export function NewsSourcesForm({ value }: { value: string[] }) {
  const [rows, setRows] = useState<string[]>(value);
  const { save, pending, error } = useSettingsSaver();
  const dirty = !sameJson(rows, value);

  return (
    <>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune source : l&apos;agent de veille n&apos;aura rien à lire.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((url, i) => (
            <li key={i} className="flex items-center gap-2">
              <Input
                aria-label={`Source ${i + 1}`}
                type="url"
                inputMode="url"
                placeholder="https://"
                value={url}
                onChange={(e) => setRows(rows.map((r, j) => (j === i ? e.target.value : r)))}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Retirer la source ${i + 1}`}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, ""])}>
        <PlusIcon />
        Ajouter une source
      </Button>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setRows(value)}
        onSave={() =>
          save([{ key: "news_sources", value: rows.map((r) => r.trim()).filter(Boolean) }], ([v]) =>
            setRows(v as string[]),
          )
        }
      />
    </>
  );
}
