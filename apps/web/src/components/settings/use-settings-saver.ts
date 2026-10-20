"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveSetting } from "@/app/(app)/settings/actions";
import { validateSetting, type SettingKey } from "@/lib/settings";

type Entry = { key: SettingKey; value: unknown };

// Valide côté navigateur (même schéma que le serveur), puis enregistre chaque clé.
// onSaved reçoit les valeurs normalisées (dédoublonnage, minuscules…) pour remettre le formulaire à jour.
export function useSettingsSaver() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save(entries: Entry[], onSaved?: (values: unknown[]) => void) {
    const normalized: unknown[] = [];
    for (const { key, value } of entries) {
      const check = validateSetting(key, value);
      if (!check.ok) {
        setError(check.error);
        toast.error(check.error);
        return;
      }
      normalized.push(check.value);
    }
    setError(null);
    startTransition(async () => {
      for (const [i, { key }] of entries.entries()) {
        const res = await saveSetting(key, normalized[i]);
        if (!res.ok) {
          setError(res.error);
          toast.error(res.error);
          return;
        }
      }
      onSaved?.(normalized);
      toast.success("Enregistré");
    });
  }

  return { save, pending, error, setError };
}

// Compare deux valeurs JSON (formulaires modifiés ou non).
export function sameJson(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function toNumberOrNull(input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (s === "") return null;
  return Number(s);
}

export function numberToInput(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}
