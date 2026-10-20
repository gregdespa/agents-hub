"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2Icon } from "lucide-react";
import type { BookStatus } from "@hapaxio/shared/database";
import { BOOK_STATUS_LABELS } from "@hapaxio/shared/constants";
import { deleteBook, updateBookStatus } from "@/app/(app)/library/actions";
import { toastResult } from "@/components/health/toast-result";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STATUSES = Object.keys(BOOK_STATUS_LABELS) as BookStatus[];

export function BookActions({ id, status, title }: { id: string; status: BookStatus; title: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState(status);
  const [pending, startTransition] = useTransition();

  function changeStatus(next: BookStatus) {
    if (next === current) return;
    const previous = current;
    setCurrent(next);
    startTransition(async () => {
      const result = await updateBookStatus({ id, status: next });
      if (!toastResult(result, `Statut : ${BOOK_STATUS_LABELS[next]}`)) setCurrent(previous);
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteBook(id);
      if (toastResult(result, "Livre supprimé")) router.push("/library");
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="grid grid-cols-3 rounded-lg bg-muted p-[3px] text-sm" role="radiogroup" aria-label="Statut du livre">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={current === s}
            disabled={pending}
            onClick={() => changeStatus(s)}
            className={cn(
              "h-9 rounded-md px-3 whitespace-nowrap transition-colors",
              current === s ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {BOOK_STATUS_LABELS[s]}
          </button>
        ))}
      </div>

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon-lg" aria-label="Supprimer le livre" disabled={pending} className="ml-auto">
            <Trash2Icon />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {title} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le livre, sa fiche, son quiz et le fichier fourni sont supprimés définitivement.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
