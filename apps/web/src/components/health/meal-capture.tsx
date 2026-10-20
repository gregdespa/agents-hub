"use client";

import { useState, useTransition, type ChangeEvent } from "react";
import { CameraIcon, ImageIcon, Loader2Icon, PencilLineIcon } from "lucide-react";
import { toast } from "sonner";
import { addMealPhoto, addMealText } from "@/app/(app)/health/actions";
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
import type { ActionResult } from "./action-result";
import { shrinkImage, uploadToCloudinary } from "./cloudinary-upload";
import { toastResult } from "./toast-result";

// Photo de repas : signature serveur -> envoi direct à Cloudinary -> ligne meals en attente -> agent nutrition.
export function MealCapture() {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = progress !== null;

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    setProgress({ done: 0, total: files.length });
    let lastResult: ActionResult | null = null;
    let sent = 0;
    for (const [i, file] of files.entries()) {
      try {
        const blob = await shrinkImage(file);
        const asset = await uploadToCloudinary(blob, "meal", file.name || "repas.jpg");
        const result = await addMealPhoto({
          publicId: asset.publicId,
          version: asset.version,
          format: asset.format,
          signature: asset.signature,
        });
        if (!result.ok) throw new Error(result.error);
        lastResult = result;
        sent += 1;
      } catch (err) {
        toast.error(`Photo ${files.length > 1 ? `${i + 1} ` : ""}non envoyée`, {
          description: err instanceof Error ? err.message : String(err),
        });
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setProgress(null);
    if (lastResult && sent > 0) {
      toastResult(lastResult, sent > 1 ? `${sent} photos envoyées` : "Photo envoyée, analyse en cours");
    }
  }

  return (
    <div className="space-y-2">
      <Button asChild size="lg" className="h-12 w-full text-base" aria-disabled={busy}>
        <label className={busy ? "pointer-events-none opacity-60" : "cursor-pointer"}>
          {progress ? <Loader2Icon className="animate-spin" /> : <CameraIcon />}
          {progress
            ? `Envoi ${Math.min(progress.done + 1, progress.total)}/${progress.total}…`
            : "Photographier un repas"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            disabled={busy}
            onChange={handleFiles}
          />
        </label>
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button asChild variant="outline" className="h-10" aria-disabled={busy}>
          <label className={busy ? "pointer-events-none opacity-60" : "cursor-pointer"}>
            <ImageIcon />
            Galerie
            <input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={handleFiles} />
          </label>
        </Button>
        <MealTextDialog disabled={busy} />
      </div>
    </div>
  );
}

function currentTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function MealTextDialog({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [defaultTime, setDefaultTime] = useState("");

  function submit(formData: FormData) {
    const description = String(formData.get("description") ?? "");
    const time = String(formData.get("time") ?? "");
    let eatenAt: string | undefined;
    const m = time.match(/^(\d{2}):(\d{2})$/);
    if (m) {
      // Heure saisie dans le fuseau du téléphone, pour aujourd'hui.
      const d = new Date();
      d.setHours(Number(m[1]), Number(m[2]), 0, 0);
      eatenAt = d.toISOString();
    }
    startTransition(async () => {
      const result = await addMealText({ description, eatenAt });
      if (toastResult(result, "Repas ajouté")) setOpen(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDefaultTime(currentTime());
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="h-10" disabled={disabled}>
          <PencilLineIcon />
          Sans photo
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ajouter un repas</DialogTitle>
          <DialogDescription>Décris ce que tu as mangé ; l&apos;agent nutrition fera l&apos;estimation.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(new FormData(e.currentTarget));
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="meal-description">Description</Label>
            <Textarea
              id="meal-description"
              name="description"
              required
              minLength={2}
              rows={3}
              placeholder="Ex. : bol de riz, poulet, brocolis ; un yaourt"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meal-time">Heure</Label>
            <Input id="meal-time" name="time" type="time" defaultValue={defaultTime} className="h-10 w-32" />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending} className="h-10">
              {pending && <Loader2Icon className="animate-spin" />}
              Ajouter
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
