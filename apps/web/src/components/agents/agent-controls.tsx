"use client";

import { useOptimistic, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Loader2Icon, PlayIcon } from "lucide-react";
import { runAgentNow, setAgentEnabled, updateRoutineRef } from "@/app/(app)/agents/actions";
import { showFireToast } from "./fire-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

export function EnabledSwitch({ id, name, enabled }: { id: string; name: string; enabled: boolean }) {
  const [, startTransition] = useTransition();
  const [value, setOptimistic] = useOptimistic(enabled);

  function toggle(next: boolean) {
    startTransition(async () => {
      setOptimistic(next);
      const res = await setAgentEnabled({ id, enabled: next });
      if (!res.ok) toast.error(res.error);
      else toast.success(next ? `${name} activé` : `${name} désactivé`);
    });
  }

  return (
    <Switch checked={value} onCheckedChange={toggle} aria-label={value ? `Désactiver ${name}` : `Activer ${name}`} />
  );
}

export function RunNowButton({ slug, name, disabled }: { slug: string; name: string; disabled?: boolean }) {
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      const result = await runAgentNow(slug);
      showFireToast(result, name);
    });
  }

  return (
    <Button size="sm" variant="outline" onClick={run} disabled={pending || disabled}>
      {pending ? <Loader2Icon className="animate-spin" /> : <PlayIcon />}
      Lancer maintenant
    </Button>
  );
}

// Identifiant de la routine sur claude.ai, pour mémoire.
export function RoutineRefField({ id, value }: { id: string; value: string | null }) {
  const initial = value ?? "";
  const [draft, setDraft] = useState(initial);
  const [pending, startTransition] = useTransition();
  const dirty = draft.trim() !== initial;

  function save(e: FormEvent) {
    e.preventDefault();
    if (!dirty || pending) return;
    startTransition(async () => {
      const res = await updateRoutineRef({ id, routineRef: draft });
      if (!res.ok) toast.error(res.error);
      else toast.success("Routine enregistrée");
    });
  }

  const inputId = `routine-ref-${id}`;
  return (
    <form onSubmit={save} className="flex min-w-48 flex-1 items-center gap-2">
      <label htmlFor={inputId} className="sr-only">
        Identifiant de la routine
      </label>
      <Input
        id={inputId}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Routine (ex. trig_…)"
        maxLength={200}
        className="h-7 min-w-0 flex-1 font-mono text-xs md:text-xs"
      />
      {dirty && (
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Enregistrer
        </Button>
      )}
    </form>
  );
}
