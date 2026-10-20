import type { BriefingRow } from "@hapaxio/shared/database";
import { Markdown } from "@/components/markdown";
import { formatDate } from "@/lib/format";

// Dernier bilan hebdomadaire d'une section (briefings kind=weekly), écrit par l'agent : affiché en Markdown.
export function WeeklyReview({ title, briefing, agent }: { title: string; briefing: BriefingRow | null; agent: string }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-sm font-medium">Bilan {title.toLowerCase()}</h2>
        {briefing && (
          <span className="text-xs text-muted-foreground">{formatDate(briefing.date, { weekday: "long", month: "long" })}</span>
        )}
      </div>
      {briefing ? (
        <Markdown className="break-words">{briefing.content_md}</Markdown>
      ) : (
        <p className="text-sm text-muted-foreground">
          Pas encore de bilan. {agent} l&apos;écrit le dimanche.
        </p>
      )}
    </section>
  );
}
