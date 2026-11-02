"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { CalendarClockIcon, Loader2Icon, PlayIcon } from "lucide-react";
import { AGENT_MODELS, agentModelLabel } from "@hapaxio/shared/constants";
import {
  enableScheduling,
  runAgentNow,
  setAgentEnabled,
  setAgentModel,
  setAllAgentsModel,
} from "@/app/(app)/agents/actions";
import { showFireToast } from "./fire-toast";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

function ModelOptions() {
  return AGENT_MODELS.map((m) => (
    <SelectItem key={m.id} value={m.id}>
      {m.label}
      <span className="text-xs text-muted-foreground">
        {m.input.toLocaleString("fr-FR")} $ / {m.output.toLocaleString("fr-FR")} $
      </span>
    </SelectItem>
  ));
}

// Modèle Claude de l'agent (Haiku par défaut). Prix affichés : entrée / sortie, en dollars par million de jetons.
export function ModelSelect({ id, name, value }: { id: string; name: string; value: string }) {
  const [, startTransition] = useTransition();
  const [model, setOptimistic] = useOptimistic(value);

  function change(next: string) {
    startTransition(async () => {
      setOptimistic(next);
      const res = await setAgentModel({ id, model: next });
      if (!res.ok) toast.error(res.error);
      else toast.success(`${name} : ${agentModelLabel(next)}`);
    });
  }

  return (
    <Select value={model} onValueChange={change}>
      <SelectTrigger size="sm" aria-label={`Modèle de ${name}`} className="min-w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <ModelOptions />
      </SelectContent>
    </Select>
  );
}

export function AllModelsSelect() {
  const [pending, startTransition] = useTransition();

  function change(next: string) {
    startTransition(async () => {
      const res = await setAllAgentsModel(next);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Tous les agents : ${agentModelLabel(next)}`);
    });
  }

  return (
    <Select value="" onValueChange={change} disabled={pending}>
      <SelectTrigger size="sm" aria-label="Appliquer un modèle à tous les agents" className="min-w-44">
        <SelectValue placeholder="Modèle pour tous…" />
      </SelectTrigger>
      <SelectContent>
        <ModelOptions />
      </SelectContent>
    </Select>
  );
}

export function EnableSchedulingButton({ label }: { label: string }) {
  const [pending, startTransition] = useTransition();

  function enable() {
    startTransition(async () => {
      const res = await enableScheduling();
      if (!res.ok) toast.error(res.error, { duration: 10_000 });
      else toast.success("Planification active : les horaires des agents seront suivis.");
    });
  }

  return (
    <Button size="sm" variant="outline" onClick={enable} disabled={pending}>
      {pending ? <Loader2Icon className="animate-spin" /> : <CalendarClockIcon />}
      {label}
    </Button>
  );
}
