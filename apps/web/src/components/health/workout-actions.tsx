"use client";

import { useState, useTransition } from "react";
import { CheckIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import type { WorkoutRow } from "@hapaxio/shared/database";
import { completeWorkout, deleteWorkout } from "@/app/(app)/health/actions";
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
import { toNumber } from "@/lib/nutrition";
import { RpePicker, rpeHint } from "./rpe-picker";
import { toastResult } from "./toast-result";

export function WorkoutActions({ workout }: { workout: WorkoutRow }) {
  return (
    <div className="-mt-1 -mr-1 flex shrink-0 items-center gap-1">
      {workout.status === "planned" && <CompleteWorkoutDialog workout={workout} />}
      <DeleteWorkoutButton id={workout.id} />
    </div>
  );
}

function CompleteWorkoutDialog({ workout }: { workout: WorkoutRow }) {
  const [open, setOpen] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(formData: FormData) {
    if (rpe === null) {
      setError("Indique l'effort perçu.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await completeWorkout({
        id: workout.id,
        rpe,
        duration_min: toNumber(String(formData.get("duration") ?? "")),
        notes: String(formData.get("notes") ?? ""),
      });
      if (toastResult(result, "Séance faite")) setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="h-9">
          <CheckIcon />
          Faite
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Séance faite</DialogTitle>
          <DialogDescription className="break-words">{workout.type}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(new FormData(e.currentTarget));
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label htmlFor={`rpe-${workout.id}`}>Effort perçu</Label>
              <span className="text-xs text-muted-foreground">{rpe === null ? "1 à 10" : rpeHint(rpe)}</span>
            </div>
            <RpePicker id={`rpe-${workout.id}`} value={rpe} onChange={setRpe} />
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor={`duration-${workout.id}`}>Durée (min)</Label>
            <Input
              id={`duration-${workout.id}`}
              name="duration"
              type="number"
              inputMode="numeric"
              min={1}
              max={600}
              defaultValue={workout.duration_min ?? ""}
              className="h-10 w-32"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`notes-${workout.id}`}>Notes</Label>
            <Textarea
              id={`notes-${workout.id}`}
              name="notes"
              rows={3}
              maxLength={2000}
              defaultValue={workout.notes ?? ""}
              placeholder="Charges réellement faites, sensations…"
            />
          </div>
          <DialogFooter>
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

function DeleteWorkoutButton({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label="Supprimer la séance" disabled={pending}>
          <Trash2Icon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Supprimer cette séance ?</AlertDialogTitle>
          <AlertDialogDescription>Cette action est définitive.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => startTransition(async () => void toastResult(await deleteWorkout(id), "Séance supprimée"))}
          >
            Supprimer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
