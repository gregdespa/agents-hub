import type { Metadata } from "next";
import Link from "next/link";
import type { AgentRow } from "@hapaxio/shared/database";
import { AGENT_SLUGS, isAgentSlug } from "@hapaxio/shared/constants";
import { requireUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { EmptyState, PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { AgentCard, type AgentCardData } from "@/components/agents/agent-card";
import { FireLog, RunLog } from "@/components/agents/agent-logs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { nextRun, routineConfigured } from "./schedule";

export const metadata: Metadata = { title: "Agents" };

function slugOrder(slug: string) {
  const i = (AGENT_SLUGS as readonly string[]).indexOf(slug);
  return i === -1 ? AGENT_SLUGS.length : i;
}

export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ agent?: string | string[] }>;
}) {
  const { supabase } = await requireUser();
  const params = await searchParams;
  const rawFilter = Array.isArray(params.agent) ? params.agent[0] : params.agent;
  const filter = rawFilter && isAgentSlug(rawFilter) ? rawFilter : null;
  const now = new Date();

  let runsQuery = supabase.from("agent_runs").select("*").order("started_at", { ascending: false }).limit(50);
  let firesQuery = supabase.from("fire_requests").select("*").order("created_at", { ascending: false }).limit(20);
  if (filter) {
    runsQuery = runsQuery.eq("agent_slug", filter);
    firesQuery = firesQuery.eq("agent_slug", filter);
  }

  const [agentsRes, runsRes, firesRes] = await Promise.all([
    supabase.from("agents").select("*").order("created_at", { ascending: true }),
    runsQuery,
    firesQuery,
  ]);

  const agents: AgentRow[] = (agentsRes.data ?? []).sort((a, b) => slugOrder(a.slug) - slugOrder(b.slug));

  // Dernière exécution de chaque agent (une requête par agent : le journal limité à 50 ne suffit pas).
  const lastRuns = await Promise.all(
    agents.map((agent) =>
      supabase
        .from("agent_runs")
        .select("status, error, summary, started_at")
        .eq("agent_slug", agent.slug)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ),
  );

  const cards: AgentCardData[] = agents.map((agent, i) => {
    const { next, invalid } = nextRun(agent.schedule_cron, now);
    return {
      agent,
      lastRun: lastRuns[i].data ?? null,
      configured: routineConfigured(agent.slug),
      next,
      invalidCrons: invalid,
    };
  });

  const names: Record<string, string> = Object.fromEntries(agents.map((a) => [a.slug, a.name]));
  const loadError = [agentsRes, runsRes, firesRes].find((r) => r.error)?.error;
  const unconfigured = cards.filter((c) => !c.configured).length;

  const filterHref = (slug: string | null) => (slug ? `/agents?agent=${slug}` : "/agents");

  return (
    <>
      <RealtimeRefresh tables={["agents", "agent_runs", "fire_requests"]} channel="agents" />
      <PageHeader
        title="Agents"
        description={
          agents.length > 0
            ? `${agents.filter((a) => a.enabled).length} actifs sur ${agents.length}${
                unconfigured > 0 ? ` · ${unconfigured} routine${unconfigured > 1 ? "s" : ""} non configurée${unconfigured > 1 ? "s" : ""}` : ""
              }`
            : undefined
        }
      />

      {loadError && (
        <p className="mb-4 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          Lecture incomplète : {loadError.message}
        </p>
      )}

      {agents.length === 0 ? (
        <EmptyState>
          Aucun agent enregistré. Le registre est créé automatiquement pour le compte propriétaire à sa première
          connexion.
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => (
            <AgentCard key={card.agent.id} data={card} now={now} />
          ))}
        </div>
      )}

      <section aria-labelledby="journal-title" className="mt-10 space-y-4">
        <div className="space-y-3">
          <h2 id="journal-title" className="text-lg font-semibold tracking-tight">
            Journal
          </h2>
          {agents.length > 0 && (
            <nav aria-label="Filtrer par agent" className="flex flex-wrap gap-1.5">
              {[null, ...agents.map((a) => a.slug)].map((slug) => {
                const active = slug === filter;
                return (
                  <Link
                    key={slug ?? "all"}
                    href={filterHref(slug)}
                    scroll={false}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {slug ? names[slug] : "Tous"}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Exécutions{filter && ` · ${names[filter] ?? filter}`}</CardTitle>
            </CardHeader>
            <CardContent>
              <RunLog runs={runsRes.data ?? []} names={names} />
            </CardContent>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardTitle>Déclenchements</CardTitle>
            </CardHeader>
            <CardContent>
              <FireLog requests={firesRes.data ?? []} names={names} now={now} />
            </CardContent>
          </Card>
        </div>
      </section>
    </>
  );
}
