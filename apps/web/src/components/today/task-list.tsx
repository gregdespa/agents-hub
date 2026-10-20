"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { ChevronDownIcon, EllipsisVerticalIcon, FlagIcon } from "lucide-react";
import type { TaskRow, TaskStatus } from "@hapaxio/shared/database";
import { PRIORITY_LABELS, TASK_PROJECT_LABELS, TASK_STATUS_LABELS } from "@hapaxio/shared/constants";
import { setTaskStatus } from "@/app/(app)/today/actions";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Tâche enrichie côté serveur (libellés de date calculés à Paris).
export type TaskItem = Pick<TaskRow, "id" | "title" | "notes" | "status" | "project" | "priority" | "due_at" | "created_at"> & {
  dueLabel: string | null;
  overdue: boolean;
};

const STATUSES: TaskStatus[] = ["todo", "doing", "done"];

function compareTasks(a: TaskItem, b: TaskItem) {
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.due_at !== b.due_at) {
    if (!a.due_at) return 1;
    if (!b.due_at) return -1;
    return a.due_at.localeCompare(b.due_at);
  }
  return a.created_at.localeCompare(b.created_at);
}

function TaskLine({ task, onStatus }: { task: TaskItem; onStatus: (status: TaskStatus) => void }) {
  const done = task.status === "done";
  return (
    <li className="flex items-start gap-3 py-2">
      <Checkbox
        checked={done}
        onCheckedChange={(checked) => onStatus(checked === true ? "done" : "todo")}
        aria-label={done ? `Rouvrir « ${task.title} »` : `Marquer « ${task.title} » comme faite`}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-sm leading-snug [overflow-wrap:anywhere]",
            done && "text-muted-foreground line-through",
          )}
        >
          {task.priority === 1 && !done && (
            <FlagIcon className="mr-1.5 -mt-0.5 inline size-3.5 text-primary" aria-label={PRIORITY_LABELS[1]} />
          )}
          {task.title}
        </p>
        {(task.project || task.dueLabel || task.status === "doing") && !done && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {task.status === "doing" && <Badge>{TASK_STATUS_LABELS.doing}</Badge>}
            {task.project && <Badge variant="secondary">{TASK_PROJECT_LABELS[task.project]}</Badge>}
            {task.dueLabel && (
              <span className={cn("text-xs text-muted-foreground", task.overdue && "font-medium text-destructive")}>
                {task.overdue ? "En retard · " : "Échéance "}
                {task.dueLabel}
              </span>
            )}
          </div>
        )}
        {task.notes && !done && (
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{task.notes}</p>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Changer le statut">
            <EllipsisVerticalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuLabel>Statut</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={task.status} onValueChange={(v) => onStatus(v as TaskStatus)}>
            {STATUSES.map((s) => (
              <DropdownMenuRadioItem key={s} value={s}>
                {TASK_STATUS_LABELS[s]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

export function TaskList({ open, doneToday }: { open: TaskItem[]; doneToday: TaskItem[] }) {
  const [, startTransition] = useTransition();
  const [tasks, applyStatus] = useOptimistic(
    [...open, ...doneToday],
    (state, change: { id: string; status: TaskStatus }) =>
      state.map((t) => (t.id === change.id ? { ...t, status: change.status } : t)),
  );

  function changeStatus(task: TaskItem, status: TaskStatus) {
    if (task.status === status) return;
    startTransition(async () => {
      applyStatus({ id: task.id, status });
      const res = await setTaskStatus({ id: task.id, status });
      if (!res.ok) toast.error(res.error);
    });
  }

  const active = tasks.filter((t) => t.status !== "done").sort(compareTasks);
  const main = active.filter((t) => t.priority !== 3);
  const later = active.filter((t) => t.priority === 3);
  const done = tasks.filter((t) => t.status === "done");

  return (
    <div className="space-y-3">
      {active.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          {done.length > 0 ? "Tout est fait. Belle journée." : "Aucune tâche ouverte."}
        </p>
      ) : (
        <>
          {main.length > 0 && (
            <ul className="divide-y">
              {main.map((t) => (
                <TaskLine key={t.id} task={t} onStatus={(s) => changeStatus(t, s)} />
              ))}
            </ul>
          )}
          {later.length > 0 && (
            <div>
              <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {PRIORITY_LABELS[3]}
              </p>
              <ul className="divide-y">
                {later.map((t) => (
                  <TaskLine key={t.id} task={t} onStatus={(s) => changeStatus(t, s)} />
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {done.length > 0 && (
        <Collapsible className="rounded-lg border">
          <CollapsibleTrigger className="group flex w-full items-center justify-between px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
            Faites aujourd&apos;hui ({done.length})
            <ChevronDownIcon className="size-4 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="divide-y border-t px-3">
              {done.map((t) => (
                <TaskLine key={t.id} task={t} onStatus={(s) => changeStatus(t, s)} />
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
