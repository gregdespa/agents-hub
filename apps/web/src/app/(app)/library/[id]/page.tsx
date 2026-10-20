import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, BookOpenCheckIcon, BrainIcon, FileTextIcon, InfoIcon, Loader2Icon } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { BookActions } from "@/components/library/book-actions";
import { asTextList, BASIS_LABELS } from "@/components/library/book-note-utils";
import { requireUser } from "@/lib/auth";
import { formatDate, todayParis } from "@/lib/format";
import { asQuiz, dueItems, reviewDate } from "@/lib/review";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Fiche de lecture" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();
  const today = todayParis();

  const [{ data: book }, { data: note }] = await Promise.all([
    supabase.from("books").select("*").eq("id", id).maybeSingle(),
    supabase.from("book_notes").select("*").eq("book_id", id).maybeSingle(),
  ]);
  if (!book) notFound();

  const keyIdeas = asTextList(note?.key_ideas);
  const practices = asTextList(note?.practices);
  const quiz = asQuiz(note?.quiz);
  const due = note ? dueItems(note.quiz, today) : [];
  const basis = note ? BASIS_LABELS[note.basis] : null;

  return (
    <div className="min-w-0 space-y-6">
      {!note && <RealtimeRefresh tables={["agent_runs", "book_notes"]} channel={`book-${id}`} />}

      <Link href="/library" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" />
        Bibliothèque
      </Link>

      <header className="space-y-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{book.title}</h1>
          {book.author && <p className="text-muted-foreground break-words">{book.author}</p>}
        </div>
        <BookActions id={book.id} status={book.status} title={book.title} />
      </header>

      {book.source_file_url && (
        <a
          href={book.source_file_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline"
        >
          <FileTextIcon className="size-4" />
          Ouvrir le fichier fourni
        </a>
      )}

      {book.user_notes && (
        <section className="space-y-1 rounded-xl border p-4">
          <h2 className="text-xs font-medium text-muted-foreground">Tes notes</h2>
          <p className="text-sm whitespace-pre-line break-words">{book.user_notes}</p>
        </section>
      )}

      {!note ? (
        <div className="flex items-start gap-3 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
          <Loader2Icon className="mt-0.5 size-4 shrink-0 animate-spin" />
          <p>
            Fiche en préparation. L&apos;agent Livres rédige le résumé, les idées clés et le quiz ; la page se met à jour
            dès qu&apos;il a fini.
          </p>
        </div>
      ) : (
        <>
          {basis && (
            <div
              className={cn(
                "flex items-start gap-2.5 rounded-xl border p-3 text-sm",
                note.basis === "general_knowledge" ? "border-amber-400/40 bg-amber-400/5" : "bg-muted/30",
              )}
            >
              <InfoIcon
                className={cn("mt-0.5 size-4 shrink-0", note.basis === "general_knowledge" ? "text-amber-400" : "text-primary")}
              />
              <p>
                <span className="font-medium">{basis.title}.</span>{" "}
                <span className="text-muted-foreground">{basis.detail}</span>
              </p>
            </div>
          )}

          <section className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
            <h2 className="flex items-center gap-2 text-sm font-medium">
              <BookOpenCheckIcon className="size-4 text-primary" />
              Pratiques à tester cette semaine
            </h2>
            {practices.length > 0 ? (
              <ul className="list-disc space-y-1.5 pl-5 text-sm">
                {practices.map((p, i) => (
                  <li key={i} className="break-words">
                    {p}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Aucune pratique proposée.</p>
            )}
          </section>

          {keyIdeas.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-medium text-muted-foreground">Idées clés</h2>
              <ol className="space-y-2">
                {keyIdeas.map((idea, i) => (
                  <li key={i} className="flex gap-3 rounded-lg border bg-card p-3 text-sm">
                    <span className="font-mono text-xs text-primary tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 break-words">{idea}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground">Résumé</h2>
            <div className="rounded-xl border bg-card p-4">
              <Markdown className="break-words">{note.summary_md}</Markdown>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">
                Quiz <span className="tabular-nums">· {quiz.length} questions</span>
              </h2>
              {due.length > 0 && (
                <Button asChild className="h-10">
                  <Link href={`/library/quiz?book=${book.id}`}>
                    <BrainIcon />
                    Réviser ({due.length})
                  </Link>
                </Button>
              )}
            </div>
            {quiz.length === 0 ? (
              <p className="text-sm text-muted-foreground">Pas encore de questions.</p>
            ) : (
              <Accordion type="multiple" className="rounded-xl border bg-card px-4">
                {quiz.map((q) => {
                  const date = reviewDate(q);
                  return (
                    <AccordionItem key={q.id} value={q.id}>
                      <AccordionTrigger className="gap-3 py-3">
                        <span className="min-w-0 break-words">{q.question}</span>
                      </AccordionTrigger>
                      <AccordionContent className="space-y-2 pb-3 text-sm">
                        <p className="whitespace-pre-line break-words">{q.answer}</p>
                        <p className="text-xs text-muted-foreground">
                          {date && date > today ? `Prochaine révision le ${formatDate(date)}` : "À réviser"}
                        </p>
                      </AccordionContent>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            )}
          </section>
        </>
      )}
    </div>
  );
}
