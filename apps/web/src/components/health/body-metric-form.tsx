"use client";

import { useRef, useTransition } from "react";
import { ChevronDownIcon, Loader2Icon } from "lucide-react";
import { addBodyMetric } from "@/app/(app)/health/actions";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toNumber } from "@/lib/nutrition";
import { MEASURE_KEYS, MEASURE_LABELS, type MeasureKey } from "./measures";
import { toastResult } from "./toast-result";

export function BodyMetricForm({ today }: { today: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();

  function submit(formData: FormData) {
    const measures: Partial<Record<MeasureKey, number>> = {};
    for (const key of MEASURE_KEYS) {
      const n = toNumber(String(formData.get(key) ?? ""));
      if (n !== null) measures[key] = n;
    }
    startTransition(async () => {
      const result = await addBodyMetric({
        date: String(formData.get("date") ?? today),
        weight_kg: toNumber(String(formData.get("weight") ?? "")),
        measures,
        notes: String(formData.get("notes") ?? ""),
      });
      if (toastResult(result, "Mesure enregistrée")) formRef.current?.reset();
    });
  }

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
      className="space-y-4 rounded-xl border bg-card p-4"
    >
      <h2 className="text-sm font-medium">Nouvelle mesure</h2>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="metric-weight">Poids (kg)</Label>
          <Input
            id="metric-weight"
            name="weight"
            type="number"
            inputMode="decimal"
            step={0.1}
            min={20}
            max={400}
            placeholder="72,5"
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="metric-date">Date</Label>
          <Input id="metric-date" name="date" type="date" required defaultValue={today} max={today} className="h-10" />
        </div>
      </div>

      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          Mesures (facultatif)
          <ChevronDownIcon className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <div className="grid grid-cols-2 gap-3">
            {MEASURE_KEYS.map((key) => (
              <div key={key} className="space-y-2">
                <Label htmlFor={`metric-${key}`}>{MEASURE_LABELS[key]} (cm)</Label>
                <Input
                  id={`metric-${key}`}
                  name={key}
                  type="number"
                  inputMode="decimal"
                  step={0.1}
                  min={1}
                  max={400}
                  className="h-10"
                />
              </div>
            ))}
            <div className="col-span-2 space-y-2">
              <Label htmlFor="metric-notes">Notes</Label>
              <Input id="metric-notes" name="notes" maxLength={1000} placeholder="Facultatif" className="h-10" />
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>

      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        Enregistrer
      </Button>
    </form>
  );
}
