import Link from "next/link";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { blockStates, type NormalizedPlan } from "./plan";

// Les trois priorités du jour, mises en avant.
export function Priorities({ priorities, stale }: { priorities: string[]; stale: boolean }) {
  if (priorities.length === 0) return null;
  return (
    <section aria-labelledby="priorities-title" className="space-y-2">
      <h2 id="priorities-title" className="text-sm font-medium text-muted-foreground">
        Priorités{stale && " (dernier briefing)"}
      </h2>
      <ol className="grid gap-2 sm:grid-cols-3">
        {priorities.map((priority, i) => (
          <li
            key={i}
            className="flex min-w-0 items-start gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              {i + 1}
            </span>
            <span className="min-w-0 text-sm leading-snug font-medium [overflow-wrap:anywhere]">{priority}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// Plan horaire : frise verticale simple.
export function DayTimeline({
  plan,
  nowHM,
  dateLabel,
}: {
  plan: NormalizedPlan;
  // Heure courante (HH:MM, Paris) si le plan est celui d'aujourd'hui, sinon null.
  nowHM: string | null;
  dateLabel: string | null;
}) {
  const states = blockStates(plan.blocks, nowHM);
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Plan horaire{dateLabel && <span className="font-normal text-muted-foreground"> · {dateLabel}</span>}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {plan.blocks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Pas de plan horaire dans le briefing.</p>
        ) : (
          <ol className="relative">
            {plan.blocks.map((block, i) => {
              const state = states[i];
              const last = i === plan.blocks.length - 1;
              return (
                <li key={`${block.start}-${i}`} className="relative flex gap-3 pb-3 last:pb-0">
                  <div className="w-11 shrink-0 pt-0.5 text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {block.start}
                  </div>
                  <div className="relative flex w-3 shrink-0 justify-center">
                    <span
                      className={cn(
                        "relative z-10 mt-1.5 size-2.5 rounded-full border-2",
                        state === "current" && "border-primary bg-primary",
                        state === "upcoming" && "border-muted-foreground bg-background",
                        state === "past" && "border-muted bg-muted",
                      )}
                    />
                    {!last && <span className="absolute top-4 bottom-0 w-px bg-border" aria-hidden />}
                  </div>
                  <div
                    className={cn(
                      "min-w-0 flex-1 rounded-md px-2 py-0.5",
                      state === "current" && "bg-primary/10",
                      state === "past" && "text-muted-foreground",
                    )}
                  >
                    <p className="text-sm leading-snug [overflow-wrap:anywhere]">{block.title}</p>
                    {block.end && (
                      <p className="font-mono text-xs tabular-nums text-muted-foreground">
                        {block.start} – {block.end}
                        {state === "current" && <span className="ml-2 font-sans text-primary">en cours</span>}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {plan.reviewQuestions.length > 0 && (
          <div className="rounded-lg border p-3 text-sm">
            <p className="mb-1 font-medium">Révisions du jour</p>
            <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
              {plan.reviewQuestions.slice(0, 3).map((q, i) => (
                <li key={i} className="[overflow-wrap:anywhere]">
                  {q.question}
                </li>
              ))}
            </ul>
            <Link href="/library" className="mt-2 inline-block text-xs text-primary hover:underline">
              Répondre dans la bibliothèque
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
