import { ExternalLinkIcon } from "lucide-react";
import type { AgentRunRow, FireRequestRow } from "@hapaxio/shared/database";
import { formatDateTime, formatRelative, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { FIRE_STATUS_LABELS, RUN_STATUS_LABELS, formatDuration } from "./labels";
import { safeLink } from "./links";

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
  sent: "",
  pending: "border-amber-500/40 text-amber-400",
  failed: "",
};

export function FireLog({ requests, names, now }: { requests: FireRequestRow[]; names: Names; now: Date }) {
  if (requests.length === 0) return <EmptyState>Aucun déclenchement pour l&apos;instant.</EmptyState>;
  return (
    <ul className="divide-y">
      {requests.map((req) => {
        const session = safeLink(req.session_url);
        return (
          <li key={req.id} className="space-y-1 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge
                variant={req.status === "failed" ? "destructive" : req.status === "sent" ? "secondary" : "outline"}
                className={FIRE_BADGE[req.status]}
              >
                {FIRE_STATUS_LABELS[req.status]}
              </Badge>
              <span className="text-sm font-medium">{names[req.agent_slug] ?? req.agent_slug}</span>
              <span className="text-xs text-muted-foreground" title={formatDateTime(req.created_at)}>
                {formatRelative(req.created_at, now)}
              </span>
              <span className="text-xs text-muted-foreground">
                · {req.attempts} tentative{req.attempts > 1 ? "s" : ""}
              </span>
            </div>
            <p className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{req.text}</p>
            {req.status === "pending" && (
              <p className="text-xs text-muted-foreground">Prochain essai à {formatTime(req.next_attempt_at)}</p>
            )}
            {req.last_error && (
              <p className="line-clamp-3 text-xs text-destructive [overflow-wrap:anywhere]">{req.last_error}</p>
            )}
            {session?.external && (
              <a
                href={session.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                <ExternalLinkIcon className="size-3" />
                Ouvrir la session
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
