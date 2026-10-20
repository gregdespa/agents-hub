import type { Metadata } from "next";
import Link from "next/link";
import { BrainIcon } from "lucide-react";
import type { BookStatus } from "@hapaxio/shared/database";
import { BOOK_STATUS_LABELS } from "@hapaxio/shared/constants";
import { EmptyState, PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { Button } from "@/components/ui/button";
import { AddBookDialog } from "@/components/library/add-book-dialog";
import { BookCard } from "@/components/library/book-card";
import { requireUser } from "@/lib/auth";
import { todayParis } from "@/lib/format";
import { dueItems } from "@/lib/review";

export const metadata: Metadata = { title: "Bibliothèque" };

// Ordre d'affichage : la lecture en cours d'abord.
const STATUS_ORDER: BookStatus[] = ["reading", "to_read", "done"];

export default async function LibraryPage() {
  const { supabase } = await requireUser();
  const today = todayParis();

  const [books, notes] = await Promise.all([
    supabase.from("books").select("*").order("created_at", { ascending: false }),
    supabase.from("book_notes").select("book_id, quiz"),
  ]);
  const loadError = books.error ?? notes.error;
  const bookRows = books.data ?? [];
  const noteByBook = new Map((notes.data ?? []).map((n) => [n.book_id, n]));
  const dueByBook = new Map((notes.data ?? []).map((n) => [n.book_id, dueItems(n.quiz, today).length]));
  const totalDue = [...dueByBook.values()].reduce((a, b) => a + b, 0);

  return (
    <div className="min-w-0">
      {/* Les fiches apparaissent quand l'agent Livres termine (book_notes n'est pas publié en temps réel). */}
      <RealtimeRefresh tables={["agent_runs", "book_notes"]} channel="library" />
      <PageHeader
        title="Bibliothèque"
        description="Livres, fiches de lecture et révision espacée."
        actions={
          <>
            {totalDue > 0 && (
              <Button asChild variant="outline" className="h-10">
                <Link href="/library/quiz">
                  <BrainIcon />
                  Réviser ({totalDue})
                </Link>
              </Button>
            )}
            <AddBookDialog />
          </>
        }
      />

      {loadError && (
        <p className="mb-4 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          Lecture incomplète : {loadError.message}
        </p>
      )}

      {bookRows.length === 0 ? (
        <EmptyState>
          Ta bibliothèque est vide. Ajoute un livre (titre, auteur, éventuellement un PDF) : l&apos;agent Livres prépare
          une fiche, des pratiques à tester et un quiz de révision.
        </EmptyState>
      ) : (
        <div className="space-y-8">
          {totalDue === 0 && noteByBook.size > 0 && (
            <p className="text-sm text-muted-foreground">Aucune question à réviser aujourd&apos;hui.</p>
          )}
          {STATUS_ORDER.map((status) => {
            const group = bookRows.filter((b) => b.status === status);
            if (group.length === 0) return null;
            return (
              <section key={status} className="space-y-3">
                <h2 className="text-sm font-medium text-muted-foreground">
                  {BOOK_STATUS_LABELS[status]} <span className="tabular-nums">· {group.length}</span>
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {group.map((book) => (
                    <li key={book.id}>
                      <BookCard book={book} hasNote={noteByBook.has(book.id)} dueCount={dueByBook.get(book.id) ?? 0} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
