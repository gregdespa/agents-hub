"use client";

import { useState } from "react";
import { Markdown } from "@/components/markdown";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import type { SettingValue } from "@/lib/settings";
import { Field, SaveBar } from "./section";
import { TagInput } from "./tag-input";
import { numberToInput, sameJson, toNumberOrNull, useSettingsSaver } from "./use-settings-saver";

type Criteria = SettingValue<"stage_criteria">;

function addMonths(isoDate: string, months: number) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function StageCriteriaForm({ value }: { value: Criteria }) {
  const initial = {
    duration_months: numberToInput(value.duration_months),
    year: numberToInput(value.year),
    start_date: value.start_date ?? "",
    countries: value.countries,
    notes: value.notes,
  };
  const [form, setForm] = useState(initial);
  const { save, pending, error } = useSettingsSaver();
  const dirty = !sameJson(form, initial);

  const months = toNumberOrNull(form.duration_months);
  const end = form.start_date && months ? addMonths(form.start_date, months) : null;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Durée (mois)" htmlFor="stage-duration">
          <Input
            id="stage-duration"
            inputMode="numeric"
            value={form.duration_months}
            onChange={(e) => setForm({ ...form, duration_months: e.target.value })}
          />
        </Field>
        <Field label="Année" htmlFor="stage-year">
          <Input
            id="stage-year"
            inputMode="numeric"
            value={form.year}
            onChange={(e) => setForm({ ...form, year: e.target.value })}
          />
        </Field>
        <Field
          label="Date de début"
          htmlFor="stage-start"
          hint={end ? `Fin vers le ${formatDate(end, { year: "numeric" })}` : "À confirmer avec l'école."}
        >
          <Input
            id="stage-start"
            type="date"
            value={form.start_date}
            onChange={(e) => setForm({ ...form, start_date: e.target.value })}
          />
        </Field>
      </div>
      <Field label="Pays visés" htmlFor="stage-countries" hint="Par ordre de priorité, codes ou noms (US, FR…).">
        <TagInput
          id="stage-countries"
          value={form.countries}
          placeholder="US"
          emptyLabel="Aucun pays"
          onChange={(countries) => setForm({ ...form, countries })}
        />
      </Field>
      <Field label="Notes" htmlFor="stage-notes" hint="Contraintes de l'école, type de poste, visa…">
        <Textarea
          id="stage-notes"
          rows={3}
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
        />
      </Field>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setForm(initial)}
        onSave={() =>
          save([
            {
              key: "stage_criteria",
              value: {
                duration_months: toNumberOrNull(form.duration_months),
                year: toNumberOrNull(form.year),
                start_date: form.start_date || null,
                countries: form.countries,
                notes: form.notes,
              },
            },
          ])
        }
      />
    </>
  );
}

export function CvEditor({ value }: { value: string }) {
  const [text, setText] = useState(value);
  const { save, pending, error } = useSettingsSaver();
  const dirty = text !== value;

  return (
    <>
      <Tabs defaultValue="edit">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="edit">Écrire</TabsTrigger>
            <TabsTrigger value="preview">Aperçu</TabsTrigger>
          </TabsList>
          <span className="text-xs text-muted-foreground tabular-nums">
            {text.length.toLocaleString("fr-FR")} caractères
          </span>
        </div>
        <TabsContent value="edit">
          <Textarea
            aria-label="CV de référence en Markdown"
            className="field-sizing-fixed h-[60vh] min-h-64 resize-y font-mono text-sm md:text-sm"
            value={text}
            placeholder={"# Grégoire Desparain\n\n## Expériences\n\n- …"}
            onChange={(e) => setText(e.target.value)}
          />
        </TabsContent>
        <TabsContent value="preview">
          <div className="h-[60vh] min-h-64 overflow-y-auto rounded-lg border p-4">
            {text.trim() ? (
              <Markdown>{text}</Markdown>
            ) : (
              <p className="text-sm text-muted-foreground">Rien à afficher pour l&apos;instant.</p>
            )}
          </div>
        </TabsContent>
      </Tabs>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setText(value)}
        onSave={() => save([{ key: "cv_markdown", value: text }])}
      />
    </>
  );
}
