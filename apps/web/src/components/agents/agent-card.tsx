import type { AgentRow, AgentRunRow } from "@hapaxio/shared/database";
import { formatUsd } from "@/lib/agents/pricing";
import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { EnabledSwitch, ModelSelect, RunNowButton } from "./agent-controls";
import { RUN_STATUS_LABELS } from "./labels";

export type AgentCardData = {
  agent: AgentRow;
  lastRun: Pick<AgentRunRow, "status" | "error" | "summary" | "started_at"> | null;
  configured: boolean;
  monthCost: number;
  next: Date | null;
  invalidCrons: string[];
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function AgentCard({ data, now }: { data: AgentCardData; now: Date }) {
  const { agent, lastRun, configured, monthCost, next, invalidCrons } = data;
  return (
    <Card size="sm" className={cn(!agent.enabled && "opacity-80")}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {agent.name}
          {!agent.enabled && <Badge variant="outline">Désactivé</Badge>}
          {!configured && (
            <Badge variant="outline" className="border-amber-500/40 text-amber-400">
              Serveur non configuré
            </Badge>
          )}
        </CardTitle>
        <CardDescription className="[overflow-wrap:anywhere]">{agent.role}</CardDescription>
        <CardAction>
          <EnabledSwitch id={agent.id} name={agent.name} enabled={agent.enabled} />
        </CardAction>
      </CardHeader>

      <CardContent>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="Horaire">{agent.schedule_label ?? "Non planifié"}</Field>
          <Field label="Prochain">
            {!agent.enabled ? (
              <span className="text-muted-foreground">Désactivé</span>
            ) : next ? (
              <span title={formatDateTime(next)}>
                {formatRelative(next, now)}
                <span className="block text-xs text-muted-foreground">{formatDateTime(next)}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">Aucun</span>
            )}
          </Field>
          <Field label="Dernière exécution">
            {agent.last_run_at ? (
              <span title={formatDateTime(agent.last_run_at)}>{formatRelative(agent.last_run_at, now)}</span>
            ) : (
              <span className="text-muted-foreground">Jamais</span>
            )}
          </Field>
          <Field label="Dernier statut">
            {lastRun ? (
              <Badge variant={lastRun.status === "ok" ? "secondary" : "destructive"}>
                {RUN_STATUS_LABELS[lastRun.status]}
              </Badge>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </Field>
          <Field label="Coût ce mois">{formatUsd(monthCost)}</Field>
        </dl>
        {lastRun?.status === "error" && lastRun.error && (
          <p className="mt-3 line-clamp-3 rounded-md bg-destructive/10 p-2 text-xs text-destructive [overflow-wrap:anywhere]">
            {lastRun.error}
          </p>
        )}
        {invalidCrons.length > 0 && (
          <p className="mt-3 text-xs text-amber-400">Cron illisible : {invalidCrons.join(", ")}</p>
        )}
      </CardContent>

      <CardFooter className="flex-wrap gap-2">
        <ModelSelect id={agent.id} name={agent.name} value={agent.model} />
        <RunNowButton slug={agent.slug} name={agent.name} disabled={!agent.enabled} />
      </CardFooter>
    </Card>
  );
}
