import { MessageSquareTextIcon } from "lucide-react";
import type { WorkoutRow } from "@hapaxio/shared/database";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { asExercises, formatSets } from "@/lib/workout-parse";
import { WorkoutActions } from "./workout-actions";

export function WorkoutCard({ workout, today }: { workout: WorkoutRow; today: string }) {
  const exercises = asExercises(workout.exercises);
  const planned = workout.status === "planned";
  const late = planned && workout.date < today;
  const isToday = workout.date === today;

  return (
    <article className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-muted-foreground">
            {isToday ? "Aujourd'hui" : formatDate(workout.date, { weekday: "long", day: "numeric", month: "long" })}
          </p>
          <h3 className="font-medium break-words">{workout.type}</h3>
        </div>
        <WorkoutActions workout={workout} />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {planned ? (
          <Badge variant={late ? "outline" : "secondary"}>{late ? "Prévue, non faite" : "Prévue"}</Badge>
        ) : (
          <Badge>Faite</Badge>
        )}
        {workout.duration_min !== null && <Badge variant="outline">{workout.duration_min} min</Badge>}
        {workout.rpe !== null && <Badge variant="outline">Effort {workout.rpe}/10</Badge>}
      </div>

      {exercises.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {exercises.map((ex, i) => {
            const sets = formatSets(ex.sets);
            return (
              <li key={i} className="flex flex-wrap gap-x-2 break-words">
                <span className="font-medium">{ex.name}</span>
                {sets && <span className="text-muted-foreground tabular-nums">{sets}</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Exercices non détaillés.</p>
      )}

      {workout.notes && <p className="text-sm whitespace-pre-line text-muted-foreground break-words">{workout.notes}</p>}

      {workout.coach_comment && (
        <div className="flex gap-2 rounded-lg border-l-2 border-primary bg-muted/40 p-3 text-sm">
          <MessageSquareTextIcon className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Coach</p>
            <p className="whitespace-pre-line break-words">{workout.coach_comment}</p>
          </div>
        </div>
      )}
    </article>
  );
}
