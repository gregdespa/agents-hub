"use client";

import { useTransition } from "react";
import { Trash2Icon } from "lucide-react";
import type { BodyMetricRow } from "@hapaxio/shared/database";
import { deleteBodyMetric } from "@/app/(app)/health/actions";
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
import { formatDate } from "@/lib/format";
import { readMeasures } from "./measures";
import { toastResult } from "./toast-result";

export function BodyMetricList({ metrics }: { metrics: BodyMetricRow[] }) {
  if (metrics.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-muted-foreground">Dernières saisies</h2>
      <ul className="divide-y rounded-xl border bg-card">
        {metrics.map((m) => {
          const measures = readMeasures(m.measures);
          return (
            <li key={m.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-0.5 text-sm">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-muted-foreground">{formatDate(m.date, { weekday: "short" })}</span>
                  {m.weight_kg !== null && (
                    <span className="font-medium tabular-nums">
                      {Number(m.weight_kg).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} kg
                    </span>
                  )}
                </p>
                {measures.length > 0 && (
                  <p className="text-xs text-muted-foreground tabular-nums break-words">
                    {measures.map((x) => `${x.label} ${x.value.toLocaleString("fr-FR")} cm`).join(" · ")}
                  </p>
                )}
                {m.notes && <p className="text-xs text-muted-foreground break-words">{m.notes}</p>}
              </div>
              <DeleteMetricButton id={m.id} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DeleteMetricButton({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Supprimer la mesure" disabled={pending} className="-my-1">
          <Trash2Icon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Supprimer cette mesure ?</AlertDialogTitle>
          <AlertDialogDescription>Cette action est définitive.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => startTransition(async () => void toastResult(await deleteBodyMetric(id), "Mesure supprimée"))}
          >
            Supprimer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
