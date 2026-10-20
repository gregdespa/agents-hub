import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon, UtensilsIcon } from "lucide-react";
import type { MealRow } from "@hapaxio/shared/database";
import { Badge } from "@/components/ui/badge";
import { formatTime } from "@/lib/format";
import { effectiveMeal, formatQuantity, MACRO_KEYS, NUTRIENT_LABELS } from "@/lib/nutrition";
import { MealActions } from "./meal-actions";

function ConfidenceBadge({ confidence }: { confidence: number }) {
  const pct = Math.round(confidence * 100);
  const level = confidence >= 0.8 ? "élevée" : confidence >= 0.6 ? "moyenne" : "faible";
  return (
    <Badge variant={confidence < 0.6 ? "destructive" : "secondary"} title={`Confiance de l'estimation : ${pct} %`}>
      Confiance {level} · {pct} %
    </Badge>
  );
}

export function MealCard({ meal }: { meal: MealRow }) {
  const eff = effectiveMeal(meal);
  const hasRange = eff.kcalLow !== null && eff.kcalHigh !== null && eff.kcalLow !== eff.kcalHigh;

  return (
    <article className="flex gap-3 rounded-xl border bg-card p-3">
      {meal.photo_url ? (
        <a
          href={meal.photo_url}
          target="_blank"
          rel="noopener noreferrer"
          className="block size-20 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-24"
        >
          {/* URL Cloudinary signée (livraison authentifiée) : pas de next/image. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={meal.photo_url}
            alt={eff.description ?? "Photo du repas"}
            loading="lazy"
            className="size-full object-cover"
          />
        </a>
      ) : (
        <div className="flex size-20 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground sm:size-24">
          <UtensilsIcon className="size-6" />
        </div>
      )}

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{formatTime(meal.eaten_at)}</p>
            <p className="text-sm font-medium break-words">
              {eff.description ?? (eff.pending ? "Repas en cours d'analyse" : "Repas sans description")}
            </p>
          </div>
          <MealActions meal={meal} />
        </div>

        {eff.pending && eff.kcal === null ? (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Loader2Icon className="size-3.5 animate-spin" />
            Analyse en cours
          </p>
        ) : (
          <>
            <p className="text-sm">
              <span className="font-semibold tabular-nums">{formatQuantity(eff.kcal, "kcal")}</span>
              {hasRange && (
                <span className="text-muted-foreground tabular-nums">
                  {" "}
                  · entre {eff.kcalLow} et {eff.kcalHigh}
                </span>
              )}
            </p>
            <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
              {MACRO_KEYS.map((key) => (
                <span key={key}>
                  {NUTRIENT_LABELS[key]} {formatQuantity(eff[key], "g")}
                </span>
              ))}
            </p>
          </>
        )}

        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {eff.pending && eff.kcal !== null && <Badge variant="outline">Analyse en cours</Badge>}
          {eff.corrected && (
            <Badge variant="outline" className="border-primary/50 text-primary">
              <CheckCircle2Icon />
              Corrigé
            </Badge>
          )}
          {!eff.pending && eff.confidence !== null && !eff.correctedFields.includes("kcal") && (
            <ConfidenceBadge confidence={eff.confidence} />
          )}
        </div>

        {eff.lowConfidence && (
          <p className="flex items-start gap-1.5 text-xs text-amber-400">
            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
            Estimation incertaine : vérifie et corrige si besoin.
          </p>
        )}
      </div>
    </article>
  );
}
