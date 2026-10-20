"use client";

import { cn } from "@/lib/utils";

// Effort perçu (RPE) de 1 à 10 : dix boutons, utilisables au pouce sur 375 px.
export function RpePicker({
  value,
  onChange,
  id,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  id?: string;
}) {
  return (
    <div id={id} role="radiogroup" aria-label="Effort perçu de 1 à 10" className="grid grid-cols-10 gap-1">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
        const active = value === n;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(active ? null : n)}
            className={cn(
              "h-9 rounded-md border text-sm tabular-nums transition-colors",
              active ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted",
            )}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

export function rpeHint(value: number | null): string {
  if (value === null) return "Facultatif";
  if (value <= 3) return "Facile";
  if (value <= 6) return "Modéré";
  if (value <= 8) return "Difficile";
  return "Maximal";
}
