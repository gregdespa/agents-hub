"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckIcon, EyeIcon, RotateCcwIcon } from "lucide-react";
import { toast } from "sonner";
import { reviewQuizItem } from "@/app/(app)/library/actions";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export type QuizCard = {
  bookId: string;
  bookTitle: string;
  id: string;
  question: string;
  answer: string;
  dueDate: string;
};

// Une carte à la fois : question -> révéler -> « Je savais » / « À revoir ».
// La file est figée au chargement : le rafraîchissement serveur après chaque réponse ne la perturbe pas.
export function QuizSession({ cards: initialCards, backHref }: { cards: QuizCard[]; backHref: string }) {
  const [cards] = useState(initialCards);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ knew: 0, again: 0 });
  const [pending, startTransition] = useTransition();

  const card = cards[index];
  const finished = index >= cards.length;

  function answer(knew: boolean) {
    if (!card) return;
    startTransition(async () => {
      const result = await reviewQuizItem({ bookId: card.bookId, questionId: card.id, knew });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setScore((s) => (knew ? { ...s, knew: s.knew + 1 } : { ...s, again: s.again + 1 }));
      setRevealed(false);
      setIndex((i) => i + 1);
    });
  }

  if (finished) {
    return (
      <div className="space-y-4 rounded-xl border bg-card p-6 text-center">
        <p className="text-lg font-medium">Révision terminée</p>
        <p className="text-sm text-muted-foreground tabular-nums">
          Je savais : {score.knew} · À revoir demain : {score.again}
        </p>
        <Button asChild variant="outline" className="h-10">
          <Link href={backHref}>Retour</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
          <span>
            Question {index + 1} sur {cards.length}
          </span>
          <span>
            Je savais : {score.knew} · À revoir : {score.again}
          </span>
        </div>
        <Progress value={(index / cards.length) * 100} className="h-1.5" aria-label="Avancement de la révision" />
      </div>

      <article className="flex min-h-64 flex-col gap-4 rounded-xl border bg-card p-5" aria-live="polite">
        <p className="text-xs text-muted-foreground break-words">{card.bookTitle}</p>
        <p className="text-lg leading-snug font-medium break-words">{card.question}</p>
        {revealed ? (
          <div className="border-t pt-4">
            <p className="text-sm leading-relaxed whitespace-pre-line break-words">{card.answer}</p>
          </div>
        ) : (
          <Button variant="outline" className="mt-auto h-12 w-full text-base" onClick={() => setRevealed(true)}>
            <EyeIcon />
            Révéler la réponse
          </Button>
        )}
      </article>

      {revealed && (
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            className="h-12 text-base"
            disabled={pending}
            onClick={() => answer(false)}
          >
            <RotateCcwIcon />
            À revoir
          </Button>
          <Button className="h-12 text-base" disabled={pending} onClick={() => answer(true)}>
            <CheckIcon />
            Je savais
          </Button>
        </div>
      )}
    </div>
  );
}
