"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, PlusIcon } from "lucide-react";
import { addBook } from "@/app/(app)/library/actions";
import { MAX_UPLOAD_BYTES, uploadToCloudinary } from "@/components/health/cloudinary-upload";
import { toastResult } from "@/components/health/toast-result";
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
import { Textarea } from "@/components/ui/textarea";

const ACCEPT = ".pdf,.txt,.md,.markdown,.epub,application/pdf,text/plain,text/markdown,application/epub+zip";

export function AddBookDialog() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const busy = pending || step !== null;

  function submit(formData: FormData) {
    const file = formData.get("file");
    const hasFile = file instanceof File && file.size > 0;
    if (hasFile && file.size > MAX_UPLOAD_BYTES) {
      setError("Fichier trop lourd (10 Mo au maximum).");
      return;
    }
    setError(null);
    startTransition(async () => {
      let uploaded: { publicId: string; version: number; signature: string } | undefined;
      if (hasFile) {
        setStep("Envoi du fichier…");
        try {
          const asset = await uploadToCloudinary(file, "book", file.name);
          uploaded = { publicId: asset.publicId, version: asset.version, signature: asset.signature };
        } catch (err) {
          setStep(null);
          setError(err instanceof Error ? err.message : String(err));
          return;
        }
      }
      setStep("Enregistrement…");
      const result = await addBook({
        title: String(formData.get("title") ?? ""),
        author: String(formData.get("author") ?? ""),
        notes: String(formData.get("notes") ?? ""),
        file: uploaded,
      });
      setStep(null);
      if (toastResult(result, "Livre ajouté")) setOpen(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
        if (next) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button className="h-10">
          <PlusIcon />
          Ajouter un livre
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ajouter un livre</DialogTitle>
          <DialogDescription>L&apos;agent Livres prépare la fiche et le quiz dans la foulée.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(new FormData(e.currentTarget));
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="book-title">Titre</Label>
            <Input id="book-title" name="title" required maxLength={300} className="h-10" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="book-author">Auteur</Label>
            <Input id="book-author" name="author" maxLength={200} className="h-10" placeholder="Facultatif" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="book-notes">Tes notes</Label>
            <Textarea
              id="book-notes"
              name="notes"
              rows={3}
              maxLength={5000}
              placeholder="Pourquoi ce livre, chapitres qui t'intéressent… (facultatif)"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="book-file">Fichier (PDF ou texte)</Label>
            <Input id="book-file" name="file" type="file" accept={ACCEPT} className="h-10 py-1.5" />
            <p className="text-xs text-muted-foreground">
              Facultatif, 10 Mo au maximum. Stocké en accès privé ; sans fichier, la fiche s&apos;appuie sur des
              connaissances générales.
            </p>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" className="h-10" disabled={busy}>
              {busy && <Loader2Icon className="animate-spin" />}
              {step ?? "Ajouter"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
