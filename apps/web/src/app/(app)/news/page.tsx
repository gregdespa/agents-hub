import type { Metadata } from "next";
import Link from "next/link";
import { XIcon } from "lucide-react";
import type { NewsItemRow } from "@hapaxio/shared/database";
import { MarkAllReadButton, NewsItemCard } from "@/components/news/news-item";
import { PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { addDays, formatDate, todayParis } from "@/lib/format";
import { requireUser } from "@/lib/auth";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Veille" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const VIEWS = [
  { id: "tout", label: "Tout" },
  { id: "non-lus", label: "Non lus" },
  { id: "sauvegardes", label: "Sauvegardés" },
] as const;
type View = (typeof VIEWS)[number]["id"];

const LIMIT = 300;

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function href(view: View, tag: string | null) {
  const p = new URLSearchParams();
  if (view !== "tout") p.set("vue", view);
  if (tag) p.set("tag", tag);
  const qs = p.toString();
  return qs ? `/news?${qs}` : "/news";
}

export default async function NewsPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
  const sp = await searchParams;
  const view: View = VIEWS.find((v) => v.id === one(sp.vue))?.id ?? "tout";
  const tag = one(sp.tag)?.trim() || null;

  let query = supabase
    .from("news_items")
    .select("id, date, title, url, source, published_at, summary, tags, relevance, is_rumor, read_at, saved, created_at")
    .order("date", { ascending: false })
    .order("relevance", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  if (view === "non-lus") query = query.is("read_at", null);
  if (view === "sauvegardes") query = query.eq("saved", true);

  const [itemsRes, unreadRes, savedRes] = await Promise.all([
    query,
    supabase.from("news_items").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase.from("news_items").select("id", { count: "exact", head: true }).eq("saved", true),
  ]);

  const all = itemsRes.data ?? [];
  const counts: Record<View, number | null> = {
    tout: null,
    "non-lus": unreadRes.count ?? 0,
    sauvegardes: savedRes.count ?? 0,
  };

  // Tags les plus fréquents de la vue, pour le filtre.
  const tagCount = new Map<string, number>();
  for (const item of all) for (const t of item.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const topTags = [...tagCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"))
    .slice(0, 16)
    .map(([t]) => t);

  const items = tag ? all.filter((i) => i.tags.includes(tag)) : all;

  // Groupement par jour (déjà trié par date puis pertinence).
  const groups: { date: string; items: typeof items }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.date === item.date) last.items.push(item);
    else groups.push({ date: item.date, items: [item] });
  }

  const today = todayParis();
  const yesterday = addDays(today, -1);
  const dayLabel = (date: string) =>
    date === today
      ? "Aujourd'hui"
      : date === yesterday
        ? "Hier"
        : formatDate(date, { weekday: "long", day: "numeric", month: "long" });

  const tagLinks = (item: Pick<NewsItemRow, "tags">) =>
    item.tags.map((t) => ({ tag: t, href: href(view, t === tag ? null : t), active: t === tag }));

  return (
    <div className="space-y-5">
      <RealtimeRefresh tables={["news_items"]} channel="news" />
      <PageHeader
        title="Veille"
        description="Actualités IA et tech sélectionnées chaque matin, triées par pertinence."
        actions={(counts["non-lus"] ?? 0) > 0 ? <MarkAllReadButton /> : undefined}
      />

      <nav aria-label="Vues" className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-[3px]">
        {VIEWS.map((v) => (
          <Link
            key={v.id}
            href={href(v.id, tag)}
            aria-current={view === v.id ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1 text-sm transition-colors",
              view === v.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {v.label}
            {counts[v.id] !== null && counts[v.id]! > 0 && (
              <span className="ml-1 text-xs text-muted-foreground tabular-nums">{counts[v.id]}</span>
            )}
          </Link>
        ))}
      </nav>

      {(topTags.length > 0 || tag) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {tag && (
            <Link
              href={href(view, null)}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground"
            >
              <span className="truncate">#{tag}</span>
              <XIcon className="size-3 shrink-0" aria-label="Retirer le filtre" />
            </Link>
          )}
          {topTags
            .filter((t) => t !== tag)
            .map((t) => (
              <Link
                key={t}
                href={href(view, t)}
                className="max-w-full truncate rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground"
              >
                #{t}
              </Link>
            ))}
        </div>
      )}

      {itemsRes.error && <p className="text-sm text-destructive">Lecture impossible : {itemsRes.error.message}</p>}

      {groups.length === 0 && !itemsRes.error ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tag
            ? `Aucune actualité avec le tag #${tag} dans cette vue.`
            : view === "non-lus"
              ? "Tout est lu."
              : view === "sauvegardes"
                ? "Aucune actualité sauvegardée. Utilise le signet pour garder une info."
                : "Aucune actualité pour l'instant. L'agent de veille passe chaque matin à 07:00."}
        </p>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.date} className="space-y-2">
              <h2 className="text-sm font-medium text-muted-foreground first-letter:uppercase">{dayLabel(group.date)}</h2>
              <div className="space-y-2">
                {group.items.map((item) => (
                  <NewsItemCard key={item.id} item={item} tagLinks={tagLinks(item)} />
                ))}
              </div>
            </section>
          ))}
          {all.length >= LIMIT && (
            <p className="text-center text-xs text-muted-foreground">Les {LIMIT} actualités les plus récentes sont affichées.</p>
          )}
        </div>
      )}
    </div>
  );
}
