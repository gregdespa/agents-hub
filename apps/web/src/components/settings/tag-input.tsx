"use client";

import { useState, type KeyboardEvent } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Liste de valeurs courtes (zones, pays…) : Entrée ou virgule pour ajouter, croix pour retirer.
export function TagInput({
  id,
  value,
  onChange,
  placeholder,
  emptyLabel = "Aucune valeur",
  transform = (s) => s,
}: {
  id?: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  emptyLabel?: string;
  transform?: (s: string) => string;
}) {
  const [draft, setDraft] = useState("");

  function add(raw: string) {
    const parts = raw
      .split(",")
      .map((s) => transform(s.trim()))
      .filter(Boolean);
    if (parts.length === 0) return;
    const lower = new Set(value.map((v) => v.toLowerCase()));
    const next = [...value];
    for (const p of parts) {
      if (!lower.has(p.toLowerCase())) {
        next.push(p);
        lower.add(p.toLowerCase());
      }
    }
    onChange(next);
    setDraft("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && draft === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex min-h-6 flex-wrap gap-1.5">
        {value.length === 0 && <span className="text-xs text-muted-foreground">{emptyLabel}</span>}
        {value.map((v) => (
          <Badge key={v} variant="secondary" className="h-6 max-w-full gap-1 pr-1">
            <span className="truncate">{v}</span>
            <button
              type="button"
              className="rounded-full p-0.5 hover:bg-foreground/10"
              aria-label={`Retirer ${v}`}
              onClick={() => onChange(value.filter((x) => x !== v))}
            >
              <XIcon />
            </button>
          </Badge>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => add(draft)}
        />
        <Button type="button" variant="outline" size="icon" aria-label="Ajouter" onClick={() => add(draft)}>
          <PlusIcon />
        </Button>
      </div>
    </div>
  );
}
