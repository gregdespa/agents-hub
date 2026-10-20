import type { Metadata } from "next";
import Link from "next/link";
import { InboxIcon } from "lucide-react";
import type { BriefingRow, TaskRow } from "@hapaxio/shared/database";
import { requireUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime, formatRelative, formatTime, parisDayRange, todayParis } from "@/lib/format";
import { PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AskJarvis } from "@/components/today/ask-jarvis";
import { BriefingCard } from "@/components/today/briefing-card";
import { DayTimeline, Priorities } from "@/components/today/day-plan";
import { normalizePlan } from "@/components/today/plan";
import { QuickAddTask } from "@/components/today/quick-add-task";
import { TaskList, type TaskItem } from "@/components/today/task-list";
import { UrgentBanner, type UrgentItem } from "@/components/today/urgent-banner";

export const metadata: Metadata = { title: "Aujourd'hui" };

const TASK_FIELDS = "id, title, notes, status, project, priority, due_at, created_at";

function toTaskItem(
  task: Pick<TaskRow, "id" | "title" | "notes" | "status" | "project" | "priority" | "due_at" | "created_at">,
  today: string,
  now: Date,
): TaskItem {
  let dueLabel: string | null = null;
  if (task.due_at) {
    const time = formatTime(task.due_at);
    const sameDay = todayParis(new Date(task.due_at)) === today;
    // Minuit à Paris : échéance « à la date », sans heure.
    const dateOnly = time === "00:00";
    if (sameDay) dueLabel = dateOnly ? "aujourd'hui" : `aujourd'hui ${time}`;
    else dueLabel = dateOnly ? formatDate(task.due_at) : formatDateTime(task.due_at);
  }
  const overdue = task.status !== "done" && !!task.due_at && new Date(task.due_at).getTime() < now.getTime();
  return { ...task, dueLabel, overdue };
}

export default async function TodayPage() {
  const { supabase } = await requireUser();
  const now = new Date();
  const today = todayParis(now);
  const { start, end } = parisDayRange(today);

  const [morningRes, eveningRes, openRes, doneRes, urgentRes, approvalsRes] = await Promise.all([
    supabase
      .from("briefings")
      .select("*")
      .eq("kind", "morning")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("briefings")
      .select("*")
      .eq("kind", "evening")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("tasks")
      .select(TASK_FIELDS)
      .in("status", ["todo", "doing"])
      .order("priority", { ascending: true })
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(200),
    supabase
      .from("tasks")
      .select(TASK_FIELDS)
      .eq("status", "done")
      .gte("done_at", start)
      .lt("done_at", end)
      .order("done_at", { ascending: false }),
    supabase
      .from("notifications")
      .select("id, title, body, link, agent_slug, created_at")
      .eq("level", "urgent")
      .is("read_at", null)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);

  const morning: BriefingRow | null = morningRes.data ?? null;
  // Bilan du soir : affiché s'il n'est pas plus ancien que le briefing du matin affiché.
  const evening: BriefingRow | null =
    eveningRes.data && (!morning || eveningRes.data.date >= morning.date) ? eveningRes.data : null;
  const morningIsToday = morning?.date === today;
  const plan = normalizePlan(morning?.plan);
  const pendingApprovals = approvalsRes.count ?? 0;

  const openTasks = (openRes.data ?? []).map((t) => toTaskItem(t, today, now));
  const doneTasks = (doneRes.data ?? []).map((t) => toTaskItem(t, today, now));

  const urgent: UrgentItem[] = (urgentRes.data ?? []).map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    link: n.link,
    agent: n.agent_slug,
    timeLabel: formatRelative(n.created_at, now),
  }));

  const loadError = [morningRes, eveningRes, openRes, doneRes, urgentRes, approvalsRes].find((r) => r.error)?.error;
  const defaultTab = evening && (!morning || evening.created_at > morning.created_at) ? "evening" : "morning";

  return (
    <>
      <RealtimeRefresh tables={["briefings", "tasks", "notifications", "approvals"]} channel="today" />
      <PageHeader
        title="Aujourd'hui"
        description={formatDate(now, { weekday: "long", day: "numeric", month: "long" })}
        actions={
          <Button asChild variant={pendingApprovals > 0 ? "default" : "outline"} size="sm">
            <Link href="/inbox">
              <InboxIcon />
              {pendingApprovals > 0
                ? `${pendingApprovals} validation${pendingApprovals > 1 ? "s" : ""} en attente`
                : "Rien à valider"}
            </Link>
          </Button>
        }
      />

      {loadError && (
        <p className="mb-4 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          Lecture incomplète : {loadError.message}
        </p>
      )}

      <UrgentBanner items={urgent} />

      <div className="space-y-6">
        <AskJarvis />

        {morning && plan.priorities.length > 0 && (
          <Priorities priorities={plan.priorities} stale={!morningIsToday} />
        )}

        <div className={cn("grid gap-6", morning && "lg:grid-cols-[minmax(0,1fr)_20rem]")}>
          {/* Sur téléphone, le plan horaire passe avant les tâches. */}
          {morning && (
            <div className="min-w-0 lg:order-last">
              <DayTimeline
                plan={plan}
                nowHM={morningIsToday ? formatTime(now) : null}
                dateLabel={morningIsToday ? null : formatDate(morning.date, { weekday: "long" })}
              />
            </div>
          )}

          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  Tâches
                  {openTasks.length > 0 && <Badge variant="secondary">{openTasks.length}</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <QuickAddTask />
                <TaskList open={openTasks} doneToday={doneTasks} />
              </CardContent>
            </Card>

            {morning && !morningIsToday && (
              <p className="text-xs text-muted-foreground">
                Pas encore de briefing aujourd&apos;hui : voici celui du {formatDate(morning.date, { weekday: "long" })}.
              </p>
            )}
            <BriefingCard morning={morning} evening={evening} today={today} defaultTab={defaultTab} />
          </div>
        </div>
      </div>
    </>
  );
}
