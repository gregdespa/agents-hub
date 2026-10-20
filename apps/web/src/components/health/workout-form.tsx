"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { createWorkout } from "@/app/(app)/health/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toNumber } from "@/lib/nutrition";
import { cn } from "@/lib/utils";
import { formatSets, parseExercisesDetailed } from "@/lib/workout-parse";
import { RpePicker, rpeHint } from "./rpe-picker";
import { toastResult } from "./toast-result";

// Saisie « en deux lignes » : ligne 1 le type, ligne 2 les exercices en format libre.
export function WorkoutForm({ today }: { today: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [exercisesText, setExercisesText] = useState("");
  const [status, setStatus] = useState<"done" | "planned">("done");
  const [rpe, setRpe] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const preview = useMemo(() => parseExercisesDetailed(exercisesText), [exercisesText]);
  const done = status === "done";

  function submit(formData: FormData) {
    startTransition(async () => {
      const result = await createWorkout({
        type: String(formData.get("type") ?? ""),
        exercisesText,
        date: String(formData.get("date") ?? today),
        status,
        duration_min: toNumber(String(formData.get("duration") ?? "")),
        rpe: done ? rpe : null,
        notes: String(formData.get("notes") ?? ""),
      });
      if (toastResult(result, done ? "Séance enregistrée" : "Séance prévue ajoutée")) {
        formRef.current?.reset();
        setExercisesText("");
        setRpe(null);
      }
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
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Saisir une séance</h2>
        <div className="grid grid-cols-2 rounded-lg bg-muted p-[3px] text-sm" role="radiogroup" aria-label="Statut">
          {(["done", "planned"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={status === s}
              onClick={() => setStatus(s)}
              className={cn(
                "h-8 rounded-md px-3 transition-colors",
                status === s ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {s === "done" ? "Faite" : "Prévue"}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="workout-type">Ligne 1 · type</Label>
        <Input id="workout-type" name="type" required maxLength={120} placeholder="Haut du corps" className="h-10" />
      </div>

      <div className="space-y-2">
        <Label htmlFor="workout-exercises">Ligne 2 · exercices</Label>
        <Textarea
          id="workout-exercises"
          value={exercisesText}
          onChange={(e) => setExercisesText(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder="Squat 3x8 60kg, Pompes 3x12, Gainage 3x45s"
        />
        {preview.length > 0 && (
          <ul className="space-y-1 rounded-lg bg-muted/50 p-2.5 text-xs" aria-label="Aperçu des exercices">
            {preview.map(({ exercise, ignored }, i) => (
              <li key={i} className="break-words">
                <span className="font-medium">{exercise.name}</span>
                {exercise.sets.length > 0 && <span className="text-muted-foreground"> — {formatSets(exercise.sets)}</span>}
                {ignored.length > 0 && <span className="text-amber-400"> · ignoré : {ignored.join(" ")}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="workout-date">Date</Label>
          <Input
            id="workout-date"
            name="date"
            type="date"
            required
            defaultValue={today}
            max={done ? today : undefined}
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="workout-duration">Durée (min)</Label>
          <Input
            id="workout-duration"
            name="duration"
            type="number"
            inputMode="numeric"
            min={1}
            max={600}
            placeholder="45"
            className="h-10"
          />
        </div>
      </div>

      {done && (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="workout-rpe">Effort perçu</Label>
            <span className="text-xs text-muted-foreground">{rpeHint(rpe)}</span>
          </div>
          <RpePicker id="workout-rpe" value={rpe} onChange={setRpe} />
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="workout-notes">Notes</Label>
        <Textarea id="workout-notes" name="notes" rows={2} maxLength={2000} placeholder="Facultatif" />
      </div>

      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        {done ? "Enregistrer la séance" : "Ajouter au planning"}
      </Button>
    </form>
  );
}
