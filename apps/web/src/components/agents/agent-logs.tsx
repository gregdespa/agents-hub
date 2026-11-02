import type { AgentRunRow, FireRequestRow } from "@hapaxio/shared/database";
import { agentModelLabel } from "@hapaxio/shared/constants";
import { formatUsd } from "@/lib/agents/pricing";
import { formatDateTime, formatRelative, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { FIRE_STATUS_LABELS, RUN_STATUS_LABELS, formatDuration } from "./labels";

type Names = Record<string, string>;

export function RunLog({ runs, names }: { runs: AgentRunRow[]; names: Names }) {
  if (runs.length === 0) return <EmptyState>Aucune exécution enregistrée.</EmptyState>;
  return (
    <ul className="divide-y">
      {runs.map((run) => {
        const duration = formatDuration(run.started_at, run.finished_at);
        return (
          <li key={run.id} className="flex gap-3 py-2.5">
            <span
              className={cn(
                "mt-1.5 size-2 shrink-0 rounded-full",
                run.status === "ok" ? "bg-primary" : "bg-destructive",
              )}
              aria-label={RUN_STATUS_LABELS[run.status]}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-medium">{names[run.agent_slug] ?? run.agent_slug}</span>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(run.started_at)}
                  {duration && ` · ${duration}`}
                  {!run.finished_at && " · en cours ou interrompue"}
                </span>
              </div>
              {run.summary && (
                <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{run.summary}</p>
              )}
              {run.error && (
                <p className="mt-0.5 text-sm whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">
                  {run.error}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const FIRE_BADGE: Record<FireRequestRow["status"], string> = {
  sent: "border-primary/40 text-primary",
  done: "",
  pending: "border-amber-500/40 text-amber-400",
  failed: "",
};

function usageLine(req: FireRequestRow): string | null {
  if (req.cost_usd == null) return req.model && req.status === "sent" ? agentModelLabel(req.model) : null;
  const tokens = (req.input_tokens ?? 0) + (req.cache_read_tokens ?? 0) + (req.cache_write_tokens ?? 0);
  const parts = [
    agentModelLabel(req.model),
    formatUsd(Number(req.cost_usd)),
    `${Math.round(tokens / 1000).toLocaleString("fr-FR")} k jetons lus`,
    `${Math.round((req.output_tokens ?? 0) / 100) / 10} k écrits`,
  ];
  if (req.web_searches) parts.push(`${req.web_searches} recherche${req.web_searches > 1 ? "s" : ""} web`);
  if (req.turns) parts.push(`${req.turns} échange${req.turns > 1 ? "s" : ""}`);
  return parts.join(" · ");
}

export function FireLog({ requests, names, now }: { requests: FireRequestRow[]; names: Names; now: Date }) {
  if (requests.length === 0) return <EmptyState>Aucun déclenchement pour l&apos;instant.</EmptyState>;
  return (
    <ul className="divide-y">
      {requests.map((req) => {
        const usage = usageLine(req);
        return (
          <li key={req.id} className="space-y-1 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge
                variant={req.status === "failed" ? "destructive" : req.status === "done" ? "secondary" : "outline"}
                className={FIRE_BADGE[req.status]}
              >
                {FIRE_STATUS_LABELS[req.status]}
              </Badge>
              <span className="text-sm font-medium">{names[req.agent_slug] ?? req.agent_slug}</span>
              <span className="text-xs text-muted-foreground" title={formatDateTime(req.created_at)}>
                {formatRelative(req.created_at, now)}
              </span>
              <span className="text-xs text-muted-foreground">
                · {req.kind === "scheduled" ? "planifiée" : `${req.attempts} tentative${req.attempts > 1 ? "s" : ""}`}
              </span>
            </div>
            {req.kind === "manual" && (
              <p className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{req.text}</p>
            )}
            {usage && <p className="text-xs text-muted-foreground tabular-nums">{usage}</p>}
            {req.result_text && (
              <p className="line-clamp-4 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{req.result_text}</p>
            )}
            {req.status === "pending" && (
              <p className="text-xs text-muted-foreground">Prochain essai à {formatTime(req.next_attempt_at)}</p>
            )}
            {req.last_error && (
              <p className="line-clamp-3 text-xs text-destructive [overflow-wrap:anywhere]">{req.last_error}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
