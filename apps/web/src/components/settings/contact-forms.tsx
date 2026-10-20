"use client";

import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { SettingValue } from "@/lib/settings";
import { Field, SaveBar } from "./section";
import { sameJson, useSettingsSaver } from "./use-settings-saver";

type Sender = SettingValue<"sender_identity">;
type Vip = SettingValue<"vip_list">;

export function SenderIdentityForm({ value }: { value: Sender }) {
  const [form, setForm] = useState<Sender>(value);
  const { save, pending, error } = useSettingsSaver();
  const dirty = !sameJson(form, value);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom" htmlFor="sender-name">
          <Input
            id="sender-name"
            value={form.name}
            autoComplete="name"
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Adresse e-mail" htmlFor="sender-email">
          <Input
            id="sender-email"
            type="email"
            value={form.email}
            autoComplete="email"
            placeholder="prenom@domaine.fr"
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </Field>
      </div>
      <Field label="Signature" htmlFor="sender-signature" hint="Ajoutée à la fin des brouillons de mails.">
        <Textarea
          id="sender-signature"
          rows={4}
          value={form.signature}
          placeholder={"Grégoire Desparain\nShakeUp"}
          onChange={(e) => setForm({ ...form, signature: e.target.value })}
        />
      </Field>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setForm(value)}
        onSave={() =>
          save([{ key: "sender_identity", value: form }], ([v]) => setForm(v as Sender))
        }
      />
    </>
  );
}

export function VipListForm({ value }: { value: Vip }) {
  const [rows, setRows] = useState<Vip>(value);
  const { save, pending, error } = useSettingsSaver();
  const dirty = !sameJson(rows, value);

  function update(i: number, patch: Partial<Vip[number]>) {
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  return (
    <>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Aucun contact VIP. Ajoute les personnes dont une réponse doit te parvenir tout de suite.
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, i) => (
            <li key={i} className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <Input
                  aria-label={`Nom du contact ${i + 1}`}
                  placeholder="Nom"
                  value={row.name}
                  onChange={(e) => update(i, { name: e.target.value })}
                />
                <Input
                  aria-label={`Adresse du contact ${i + 1}`}
                  type="email"
                  placeholder="adresse@domaine.fr"
                  value={row.email}
                  onChange={(e) => update(i, { email: e.target.value })}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Retirer le contact ${i + 1}`}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, { name: "", email: "" }])}>
        <PlusIcon />
        Ajouter un contact
      </Button>
      <SaveBar
        dirty={dirty}
        pending={pending}
        error={error}
        onReset={() => setRows(value)}
        onSave={() => save([{ key: "vip_list", value: rows }], ([v]) => setRows(v as Vip))}
      />
    </>
  );
}
