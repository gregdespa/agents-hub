"use client";

import { AlertTriangleIcon, InfoIcon } from "lucide-react";
import type { JobFlag } from "@hapaxio/shared/database";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const FLAG_LABELS: Record<string, string> = {
  us_work_authorization: "Autorisation de travail US",
  work_authorization: "Autorisation de travail",
  visa: "Visa",
  visa_sponsorship: "Parrainage de visa",
  nationality: "Nationalité",
  citizenship: "Citoyenneté",
  security_clearance: "Habilitation",
  duration: "Durée",
  duration_mismatch: "Durée incompatible",
  dates: "Dates",
  degree: "Diplôme",
  language: "Langue",
  location: "Lieu",
  onsite: "Présentiel",
};

export function flagLabel(flag: string): string {
  return FLAG_LABELS[flag] ?? flag.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
}

// requirements_flags est écrit par l'agent : on ne garde que les entrées lisibles.
export function normalizeFlags(raw: unknown): JobFlag[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((f): JobFlag[] => {
    if (typeof f === "string") return [{ flag: f, blocking: false }];
    if (!f || typeof f !== "object" || typeof (f as JobFlag).flag !== "string") return [];
    const { flag, detail, blocking } = f as JobFlag;
    return [{ flag, detail: typeof detail === "string" ? detail : undefined, blocking: blocking === true }];
  });
}

export function hasBlockingFlag(raw: unknown): boolean {
  return normalizeFlags(raw).some((f) => f.blocking);
}

// Badges compacts, détail au survol (tableau).
export function FlagBadges({ flags, max = 3 }: { flags: JobFlag[]; max?: number }) {
  if (flags.length === 0) return <span className="text-xs text-muted-foreground">–</span>;
  const shown = flags.slice(0, max);
  const rest = flags.length - shown.length;
  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex flex-wrap gap-1">
        {shown.map((f, i) => (
          <Tooltip key={`${f.flag}-${i}`}>
            <TooltipTrigger asChild>
              <Badge
                variant={f.blocking ? "destructive" : "outline"}
                tabIndex={0}
                className="max-w-40 cursor-help"
                aria-label={`${flagLabel(f.flag)}${f.blocking ? " (bloquant)" : ""}${f.detail ? ` : ${f.detail}` : ""}`}
              >
                {f.blocking ? <AlertTriangleIcon /> : <InfoIcon />}
                <span className="truncate">{flagLabel(f.flag)}</span>
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              <span>
                {f.blocking ? "Bloquant. " : ""}
                {f.detail || "Pas de détail fourni."}
              </span>
            </TooltipContent>
          </Tooltip>
        ))}
        {rest > 0 && <Badge variant="outline">+{rest}</Badge>}
      </div>
    </TooltipProvider>
  );
}

// Liste détaillée (fiche, cartes sur téléphone) : pas de survol sur écran tactile.
export function FlagList({ flags }: { flags: JobFlag[] }) {
  if (flags.length === 0) return <p className="text-sm text-muted-foreground">Aucune exigence signalée.</p>;
  return (
    <ul className="space-y-2">
      {flags.map((f, i) => (
        <li key={`${f.flag}-${i}`} className="flex gap-2 text-sm">
          {f.blocking ? (
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
          ) : (
            <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <div className="min-w-0">
            <p className={f.blocking ? "font-medium text-destructive" : "font-medium"}>
              {flagLabel(f.flag)}
              {f.blocking && " · bloquant"}
            </p>
            {f.detail && <p className="text-muted-foreground break-words">{f.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
