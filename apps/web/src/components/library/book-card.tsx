import Link from "next/link";
import { FileTextIcon, Loader2Icon } from "lucide-react";
import type { BookRow } from "@hapaxio/shared/database";
import { Badge } from "@/components/ui/badge";

export function BookCard({ book, hasNote, dueCount }: { book: BookRow; hasNote: boolean; dueCount: number }) {
  return (
    <Link
      href={`/library/${book.id}`}
      className="flex h-full flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div className="min-w-0">
        <h3 className="font-medium break-words">{book.title}</h3>
        {book.author && <p className="text-sm text-muted-foreground break-words">{book.author}</p>}
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
        {hasNote ? (
          <Badge variant="secondary">Fiche prête</Badge>
        ) : (
          <Badge variant="outline">
            <Loader2Icon className="animate-spin" />
            Fiche en préparation
          </Badge>
        )}
        {dueCount > 0 && <Badge>{dueCount === 1 ? "1 question à revoir" : `${dueCount} questions à revoir`}</Badge>}
        {book.source_file_url && (
          <Badge variant="outline" title="Fichier fourni">
            <FileTextIcon />
            Fichier
          </Badge>
        )}
      </div>
    </Link>
  );
}
