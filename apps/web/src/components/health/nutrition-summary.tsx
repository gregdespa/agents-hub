import Link from "next/link";
import { Progress } from "@/components/ui/progress";
import { formatQuantity, NUTRIENT_KEYS, NUTRIENT_LABELS, progress, type DayTotals, type NutritionTarget } from "@/lib/nutrition";
import { cn } from "@/lib/utils";

export function NutritionSummary({
  totals,
  target,
  goalTitle,
}: {
  totals: DayTotals;
  target: NutritionTarget | null;
  goalTitle: string | null;
}) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-medium">Total du jour</h2>
        {target && goalTitle && <span className="text-xs text-muted-foreground">Objectif : {goalTitle}</span>}
      </div>

      <ul className="space-y-3">
        {NUTRIENT_KEYS.map((key) => {
          const unit = key === "kcal" ? "kcal" : "g";
          const value = totals[key];
          const goal = target?.[key];
          const p = goal ? progress(value, goal) : null;
          return (
            <li key={key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className={cn(key === "kcal" ? "font-medium" : "text-muted-foreground")}>{NUTRIENT_LABELS[key]}</span>
                <span className="tabular-nums">
                  <span className={cn(key === "kcal" && "text-base font-semibold")}>{formatQuantity(value, unit)}</span>
                  {goal && <span className="text-muted-foreground"> / {formatQuantity(goal, unit)}</span>}
                </span>
              </div>
              {p && (
                <Progress
                  value={p.percent}
                  aria-label={`${NUTRIENT_LABELS[key]} : ${p.percent} % de l'objectif`}
                  className={cn("h-2", p.over && "[&>[data-slot=progress-indicator]]:bg-amber-400")}
                />
              )}
            </li>
          );
        })}
      </ul>

      {totals.incomplete > 0 && (
        <p className="text-xs text-muted-foreground">
          {totals.incomplete === 1 ? "1 repas" : `${totals.incomplete} repas`} sans estimation pour l&apos;instant : total
          partiel.
        </p>
      )}
      {!target && (
        <p className="text-xs text-muted-foreground">
          Aucun objectif nutrition actif.{" "}
          <Link href="/settings" className="text-primary underline-offset-4 hover:underline">
            Le définir dans Réglages
          </Link>
        </p>
      )}
    </section>
  );
}
