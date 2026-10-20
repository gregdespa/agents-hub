"use client";

import { useState, useTransition } from "react";
import { DownloadIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { deleteHealthData } from "@/app/(app)/settings/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const CONFIRM_WORD = "SUPPRIMER";

export function DataSection() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, startTransition] = useTransition();
  const [photosLeft, setPhotosLeft] = useState<number | null>(null);

  function confirmDelete() {
    startTransition(async () => {
      const res = await deleteHealthData(typed);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { meals, workouts, body_metrics } = res.deleted;
      toast.success(`Supprimé : ${meals} repas, ${workouts} séances, ${body_metrics} mesures`);
      setPhotosLeft(res.photos);
      setOpen(false);
      setTyped("");
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">Exporter toutes mes données</p>
          <p className="text-xs text-muted-foreground">Un fichier JSON avec chaque table : réglages, tâches, santé, leads…</p>
        </div>
        <Button asChild variant="outline" className="shrink-0">
          <a href="/api/export" download>
            <DownloadIcon />
            Exporter
          </a>
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-destructive/40 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">Supprimer mes données de santé</p>
          <p className="text-xs text-muted-foreground">
            Repas (photos comprises), séances et mesures corporelles.
          </p>
        </div>
        <AlertDialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setTyped("");
          }}
        >
          <AlertDialogTrigger asChild>
            <Button variant="destructive" className="shrink-0">
              <Trash2Icon />
              Supprimer
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer les données de santé ?</AlertDialogTitle>
              <AlertDialogDescription>
                Tous les repas, séances et mesures seront effacés de la base, sans retour possible. Exporte tes
                données avant si tu veux les garder.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-delete">Tape {CONFIRM_WORD} pour confirmer</Label>
              <Input
                id="confirm-delete"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={pending}>Annuler</AlertDialogCancel>
              {/* Bouton simple (pas AlertDialogAction) : la fenêtre reste ouverte pendant la suppression. */}
              <Button variant="destructive" disabled={typed !== CONFIRM_WORD || pending} onClick={confirmDelete}>
                {pending && <Loader2Icon className="animate-spin" />}
                Supprimer définitivement
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {photosLeft !== null && photosLeft > 0 && (
        <p className="rounded-lg border p-3 text-sm">
          {photosLeft} photo{photosLeft > 1 ? "s" : ""} de repas {photosLeft > 1 ? "sont" : "est"} encore stockée
          {photosLeft > 1 ? "s" : ""} sur Cloudinary (suppression refusée). Supprime-les depuis la médiathèque Cloudinary.
        </p>
      )}
    </div>
  );
}
