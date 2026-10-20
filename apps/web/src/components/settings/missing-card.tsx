import { CircleCheckIcon, CircleDashedIcon } from "lucide-react";
import type { MissingSetting } from "@/lib/settings";

// Paramètres que la spec demande à l'utilisateur : les agents n'inventent rien à leur place.
export function MissingCard({ missing }: { missing: MissingSetting[] }) {
  if (missing.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-lg border p-3 text-sm text-muted-foreground">
        <CircleCheckIcon className="size-4 shrink-0 text-primary" />
        Tous les paramètres demandés par les agents sont renseignés.
      </p>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
      <div className="space-y-1">
        <p className="text-sm font-medium">À compléter ({missing.length})</p>
        <p className="text-xs text-muted-foreground">
          Les agents n&apos;inventent rien : sans ces paramètres, ils travaillent à l&apos;aveugle ou s&apos;abstiennent.
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {missing.map((m) => (
          <li key={m.id}>
            <a
              href={`#${m.anchor}`}
              className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs hover:border-primary hover:text-primary"
            >
              <CircleDashedIcon className="size-3.5" />
              {m.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
