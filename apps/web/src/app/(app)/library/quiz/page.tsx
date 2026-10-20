import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { QuizSession, type QuizCard } from "@/components/library/quiz-session";
import { requireUser } from "@/lib/auth";
import { todayParis } from "@/lib/format";
import { dueItems, reviewDate } from "@/lib/review";

export const metadata: Metadata = { title: "Révision" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function QuizPage({ searchParams }: { searchParams: Promise<{ book?: string | string[] }> }) {
  const { book: bookParam } = await searchParams;
  const bookId = typeof bookParam === "string" && UUID_RE.test(bookParam) ? bookParam : null;
  const { supabase } = await requireUser();
  const today = todayParis();

  let notesQuery = supabase.from("book_notes").select("book_id, quiz");
  let booksQuery = supabase.from("books").select("id, title, author");
  if (bookId) {
    notesQuery = notesQuery.eq("book_id", bookId);
    booksQuery = booksQuery.eq("id", bookId);
  }
  const [notes, books] = await Promise.all([notesQuery, booksQuery]);
  const titles = new Map((books.data ?? []).map((b) => [b.id, b.title]));

  // Les plus en retard d'abord ; ordre stable pour un rendu serveur déterministe.
  const cards: QuizCard[] = (notes.data ?? [])
    .flatMap((n) =>
      dueItems(n.quiz, today).map((item) => ({
        bookId: n.book_id,
        bookTitle: titles.get(n.book_id) ?? "Livre",
        id: item.id,
        question: item.question,
        answer: item.answer,
        dueDate: reviewDate(item) ?? "",
      })),
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.bookTitle.localeCompare(b.bookTitle));

  const scopeTitle = bookId ? titles.get(bookId) : null;
  const backHref = bookId ? `/library/${bookId}` : "/library";
  const error = notes.error ?? books.error;

  return (
    <div className="mx-auto min-w-0 max-w-xl">
      <Link
        href={backHref}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        {bookId ? "Fiche du livre" : "Bibliothèque"}
      </Link>
      <PageHeader
        title="Révision"
        description={scopeTitle ? `Questions de « ${scopeTitle} »` : "Questions à revoir aujourd'hui, tous livres confondus."}
      />
      {error ? (
        <p className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">Lecture impossible : {error.message}</p>
      ) : cards.length === 0 ? (
        <EmptyState>
          Rien à réviser aujourd&apos;hui. Les prochaines questions reviendront à leur date (1, 3, 7 puis 21 jours).
        </EmptyState>
      ) : (
        <QuizSession cards={cards} backHref={backHref} />
      )}
    </div>
  );
}
