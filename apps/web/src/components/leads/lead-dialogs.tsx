"use client";

import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { PlusIcon, SearchIcon } from "lucide-react";
import { LEAD_PROJECT_LABELS } from "@hapaxio/shared/constants";
import type { LeadProject } from "@hapaxio/shared/database";
import { createLead, searchLeads } from "@/app/(app)/leads/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export function SearchLeadsDialog() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, startTransition] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await searchLeads(text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.level === "success") toast.success(res.message);
      else toast.info(res.message);
      setText("");
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <SearchIcon />
          Chercher des leads
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Chercher des leads</DialogTitle>
            <DialogDescription>
              L&apos;agent Leads cherche, note et prépare un brouillon de mail par prospect. Rien n&apos;est envoyé.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="lead-search">Demande</Label>
            <Textarea
              id="lead-search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ex. : 20 salles de concert autour de Lille"
              maxLength={1000}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Annuler
            </Button>
            <Button type="submit" disabled={busy || text.trim().length < 3}>
              {busy ? "Envoi…" : "Lancer la recherche"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const EMPTY = { company: "", contact_name: "", contact_email: "", role: "", city: "", source_url: "", fit_score: "", notes: "" };

export function AddLeadDialog({ defaultProject }: { defaultProject: LeadProject }) {
  const [open, setOpen] = useState(false);
  const [project, setProject] = useState<LeadProject>(defaultProject);
  const [form, setForm] = useState(EMPTY);
  const [busy, startTransition] = useTransition();
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const score = form.fit_score.trim() === "" ? null : Number(form.fit_score);
    startTransition(async () => {
      const res = await createLead({
        project,
        company: form.company,
        contact_name: form.contact_name,
        contact_email: form.contact_email.trim(),
        role: form.role,
        city: form.city,
        source_url: form.source_url.trim(),
        fit_score: score,
        notes: form.notes,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${form.company} ajouté`);
      setForm(EMPTY);
      setOpen(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setProject(defaultProject);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <PlusIcon />
          Ajouter
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Nouveau lead</DialogTitle>
            <DialogDescription>Données minimales : entreprise, contact professionnel, source.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="nl-project">Projet</Label>
              <Select value={project} onValueChange={(v) => setProject(v as LeadProject)}>
                <SelectTrigger id="nl-project" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {(Object.keys(LEAD_PROJECT_LABELS) as LeadProject[]).map((p) => (
                    <SelectItem key={p} value={p}>
                      {LEAD_PROJECT_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-company">Entreprise *</Label>
              <Input id="nl-company" value={form.company} onChange={set("company")} required maxLength={200} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-contact">Contact</Label>
              <Input id="nl-contact" value={form.contact_name} onChange={set("contact_name")} maxLength={200} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-email">E-mail professionnel</Label>
              <Input id="nl-email" type="email" value={form.contact_email} onChange={set("contact_email")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-role">Rôle</Label>
              <Input id="nl-role" value={form.role} onChange={set("role")} maxLength={200} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-city">Ville</Label>
              <Input id="nl-city" value={form.city} onChange={set("city")} maxLength={200} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="nl-source">Source (lien)</Label>
              <Input id="nl-source" type="url" value={form.source_url} onChange={set("source_url")} placeholder="https://" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-score">Score (0 à 100)</Label>
              <Input
                id="nl-score"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={form.fit_score}
                onChange={set("fit_score")}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="nl-notes">Notes</Label>
              <Textarea id="nl-notes" value={form.notes} onChange={set("notes")} maxLength={5000} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Annuler
            </Button>
            <Button type="submit" disabled={busy || !form.company.trim()}>
              Ajouter le lead
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
