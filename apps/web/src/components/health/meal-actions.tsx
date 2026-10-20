"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, PencilIcon, Trash2Icon } from "lucide-react";
import type { MealRow } from "@hapaxio/shared/database";
import { correctMeal, deleteMeal } from "@/app/(app)/health/actions";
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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { normalizeCorrection, NUTRIENT_KEYS, NUTRIENT_LABELS, toNumber, type NutrientKey } from "@/lib/nutrition";
import { toastResult } from "./toast-result";

const UNITS: Record<NutrientKey, string> = { kcal: "kcal", protein_g: "g", carbs_g: "g", fat_g: "g" };

function readNumber(formData: FormData, key: string): number | null {
  return toNumber(String(formData.get(key) ?? ""));
}

export function MealActions({ meal }: { meal: MealRow }) {
  return (
    <div className="-mt-1 -mr-1 flex shrink-0">
      <CorrectMealDialog meal={meal} />
      <DeleteMealButton id={meal.id} />
    </div>
  );
}

function CorrectMealDialog({ meal }: { meal: MealRow }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const correction = normalizeCorrection(meal.user_correction);
  const hasCorrection = Object.keys(correction).length > 0;

  function save(formData: FormData) {
    const description = String(formData.get("description") ?? "").trim();
    startTransition(async () => {
      const result = await correctMeal({
        id: meal.id,
        description: description || undefined,
        kcal: readNumber(formData, "kcal"),
        protein_g: readNumber(formData, "protein_g"),
        carbs_g: readNumber(formData, "carbs_g"),
        fat_g: readNumber(formData, "fat_g"),
      });
      if (toastResult(result, "Correction enregistrée")) setOpen(false);
    });
  }

  function reset() {
    startTransition(async () => {
      const result = await correctMeal({ id: meal.id });
      if (toastResult(result, "Correction effacée")) setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label="Corriger le repas">
          <PencilIcon />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Corriger le repas</DialogTitle>
          <DialogDescription>
            Ta correction l&apos;emporte sur l&apos;estimation. Un champ vide garde l&apos;estimation.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(new FormData(e.currentTarget));
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor={`desc-${meal.id}`}>Description</Label>
            <Textarea
              id={`desc-${meal.id}`}
              name="description"
              rows={2}
              defaultValue={correction.description ?? ""}
              placeholder={meal.description ?? "Ce que tu as mangé"}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {NUTRIENT_KEYS.map((key) => {
              const estimate = toNumber(meal[key]);
              return (
                <div key={key} className="space-y-2">
                  <Label htmlFor={`${key}-${meal.id}`}>
                    {NUTRIENT_LABELS[key]} ({UNITS[key]})
                  </Label>
                  <Input
                    id={`${key}-${meal.id}`}
                    name={key}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={key === "kcal" ? 1 : 0.1}
                    className="h-10"
                    defaultValue={correction[key] ?? ""}
                    placeholder={estimate !== null ? `Estimé : ${estimate}` : "—"}
                  />
                </div>
              );
            })}
          </div>
          <DialogFooter className="gap-2">
            {hasCorrection && (
              <Button type="button" variant="ghost" className="h-10" disabled={pending} onClick={reset}>
                Revenir à l&apos;estimation
              </Button>
            )}
            <Button type="submit" className="h-10" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteMealButton({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label="Supprimer le repas" disabled={pending}>
          <Trash2Icon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Supprimer ce repas ?</AlertDialogTitle>
          <AlertDialogDescription>La ligne et sa photo sont supprimées définitivement.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => startTransition(async () => void toastResult(await deleteMeal(id), "Repas supprimé"))}
          >
            Supprimer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
