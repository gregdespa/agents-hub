"use client";

import { useOptimistic, useTransition } from "react";
import Link from "next/link";
import { BookmarkIcon, CheckIcon, ExternalLinkIcon, StarIcon, Undo2Icon } from "lucide-react";
import { toast } from "sonner";
import type { NewsItemRow } from "@hapaxio/shared/database";
import { markAllRead, setRead, setSaved } from "@/app/(app)/news/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type Item = Pick<
  NewsItemRow,
  "id" | "title" | "url" | "source" | "published_at" | "summary" | "tags" | "relevance" | "is_rumor" | "read_at" | "saved"
>;

function hostname(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Stars({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span role="img" className="inline-flex shrink-0 items-center gap-px" aria-label={`Pertinence ${value} sur 5`} title={`Pertinence ${value}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <StarIcon
          key={i}
          aria-hidden
          className={cn("size-3", i <= value ? "fill-primary text-primary" : "text-muted-foreground/40")}
        />
      ))}
    </span>
  );
}

export function NewsItemCard({ item, tagLinks }: { item: Item; tagLinks: { tag: string; href: string; active: boolean }[] }) {
  const [state, setState] = useOptimistic(
    { read: item.read_at !== null, saved: item.saved },
    (current, patch: Partial<{ read: boolean; saved: boolean }>) => ({ ...current, ...patch }),
  );
  const [, startTransition] = useTransition();

  function toggleRead(read: boolean) {
    startTransition(async () => {
      setState({ read });
      const res = await setRead(item.id, read);
      if (!res.ok) toast.error(res.error);
    });
  }

  function toggleSaved() {
    const saved = !state.saved;
    startTransition(async () => {
      setState({ saved });
      const res = await setSaved(item.id, saved);
      if (!res.ok) toast.error(res.error);
      else toast.success(saved ? "Sauvegardé" : "Retiré des sauvegardes");
    });
  }

  return (
    <article className={cn("space-y-2 rounded-lg border p-3 transition-opacity sm:p-4", state.read && "opacity-60")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (!state.read) toggleRead(true);
            }}
            className="group inline font-medium break-words hover:underline hover:underline-offset-2"
          >
            {item.title}
            <ExternalLinkIcon className="ml-1 inline size-3.5 text-muted-foreground group-hover:text-foreground" />
          </a>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <Stars value={item.relevance} />
            <span className="break-all">{item.source || hostname(item.url)}</span>
            {item.published_at && <span>· {formatDate(item.published_at, { year: "numeric" })}</span>}
            {!item.published_at && <span>· date de la source non indiquée</span>}
            {item.is_rumor && (
              <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                rumeur
              </Badge>
            )}
          </div>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={state.saved ? "Retirer des sauvegardes" : "Sauvegarder"}
            aria-pressed={state.saved}
            onClick={toggleSaved}
          >
            <BookmarkIcon className={cn(state.saved && "fill-primary text-primary")} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={state.read ? "Marquer non lu" : "Marquer lu"}
            onClick={() => toggleRead(!state.read)}
          >
            {state.read ? <Undo2Icon /> : <CheckIcon />}
          </Button>
        </div>
      </div>
      {item.summary && <p className="text-sm break-words whitespace-pre-line text-muted-foreground">{item.summary}</p>}
      {tagLinks.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tagLinks.map((t) => (
            <Badge key={t.tag} asChild variant={t.active ? "default" : "outline"} className="max-w-full">
              <Link href={t.href}>
                <span className="truncate">#{t.tag}</span>
              </Link>
            </Badge>
          ))}
        </div>
      )}
    </article>
  );
}

export function MarkAllReadButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await markAllRead();
          if (res.ok) toast.success("Tout est marqué comme lu");
          else toast.error(res.error);
        })
      }
    >
      <CheckIcon />
      Tout marquer lu
    </Button>
  );
}
