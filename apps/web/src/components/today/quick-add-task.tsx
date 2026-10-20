"use client";

import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Loader2Icon, PlusIcon } from "lucide-react";
import type { TaskProject } from "@hapaxio/shared/database";
import { PRIORITY_LABELS, TASK_PROJECT_LABELS } from "@hapaxio/shared/constants";
import { createTask } from "@/app/(app)/today/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NO_PROJECT = "none";
const PROJECTS = Object.keys(TASK_PROJECT_LABELS) as TaskProject[];

// Ajout rapide : titre, projet et priorité optionnels.
export function QuickAddTask() {
  const [title, setTitle] = useState("");
  const [project, setProject] = useState<string>(NO_PROJECT);
  const [priority, setPriority] = useState<"1" | "2" | "3">("2");
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    const value = title.trim();
    if (!value || pending) return;
    startTransition(async () => {
      const res = await createTask({
        title: value,
        project: project === NO_PROJECT ? null : (project as TaskProject),
        priority: Number(priority) as 1 | 2 | 3,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setTitle("");
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <label htmlFor="quick-task" className="sr-only">
        Nouvelle tâche
      </label>
      <Input
        id="quick-task"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Nouvelle tâche…"
        maxLength={300}
        className="basis-full sm:basis-0 sm:flex-1"
      />
      <Select value={project} onValueChange={setProject}>
        <SelectTrigger size="sm" aria-label="Projet" className="min-w-0 flex-1 sm:flex-none">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_PROJECT}>Sans projet</SelectItem>
          {PROJECTS.map((p) => (
            <SelectItem key={p} value={p}>
              {TASK_PROJECT_LABELS[p]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={priority} onValueChange={(v) => setPriority(v as "1" | "2" | "3")}>
        <SelectTrigger size="sm" aria-label="Priorité" className="min-w-0 flex-1 sm:flex-none">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(["1", "2", "3"] as const).map((p) => (
            <SelectItem key={p} value={p}>
              {PRIORITY_LABELS[Number(p) as 1 | 2 | 3]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="submit" size="sm" disabled={pending || !title.trim()}>
        {pending ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
        Ajouter
      </Button>
    </form>
  );
}
