import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon, InfoIcon } from "lucide-react";
import type { ApprovalStatus, PostProject, SocialPostRow } from "@hapaxio/shared/database";
import { PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { mondayOf, parisDay } from "@/components/social/paris-time";
import { PostCard } from "@/components/social/post-card";
import { PreparePostButton, SocialFilters } from "@/components/social/social-toolbar";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { addDays, formatDate, parisDayRange, todayParis } from "@/lib/format";
import { parseSetting } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Réseaux sociaux" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const PROJECTS: PostProject[] = ["shakeup", "hapaxio", "perso"];

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SocialPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
  const sp = await searchParams;

  const today = todayParis();
  const weekParam = one(sp.semaine);
  const monday = mondayOf(weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? weekParam : today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const start = parisDayRange(monday).start;
  const end = parisDayRange(addDays(monday, 7)).start;

  const projectParam = one(sp.fil);
  const project = PROJECTS.find((p) => p === projectParam) ?? null;
  const platform = one(sp.plateforme)?.trim().toLowerCase() || null;

  let weekQuery = supabase
    .from("social_posts")
    .select("*")
    .gte("scheduled_for", start)
    .lt("scheduled_for", end)
    .order("scheduled_for");
  let unscheduledQuery = supabase
    .from("social_posts")
    .select("*")
    .is("scheduled_for", null)
    .neq("status", "published")
    .order("created_at", { ascending: false })
    .limit(50);
  if (project) {
    weekQuery = weekQuery.eq("project", project);
    unscheduledQuery = unscheduledQuery.eq("project", project);
  }
  if (platform) {
    weekQuery = weekQuery.eq("platform", platform);
    unscheduledQuery = unscheduledQuery.eq("platform", platform);
  }

  const [weekRes, unscheduledRes, platformsRes, usedPlatformsRes] = await Promise.all([
    weekQuery,
    unscheduledQuery,
    supabase.from("settings").select("value").eq("key", "social_platforms").maybeSingle(),
    supabase.from("social_posts").select("platform").limit(500),
  ]);

  const weekPosts = weekRes.data ?? [];
  const unscheduled = unscheduledRes.data ?? [];
  const settingsPlatforms = parseSetting("social_platforms", platformsRes.data?.value).value;
  const platforms = [
    ...new Set([...settingsPlatforms, ...(usedPlatformsRes.data ?? []).map((r) => r.platform)]),
  ];

  // Statut des validations liées (approvals.ref_table = social_posts).
  const ids = [...weekPosts, ...unscheduled].map((p) => p.id);
  const approvalByPost = new Map<string, ApprovalStatus>();
  if (ids.length > 0) {
    const { data: approvals } = await supabase
      .from("approvals")
      .select("ref_id, status, created_at")
      .eq("ref_table", "social_posts")
      .in("ref_id", ids)
      .order("created_at");
    for (const a of approvals ?? []) if (a.ref_id) approvalByPost.set(a.ref_id, a.status);
  }

  const byDay = new Map<string, SocialPostRow[]>(days.map((d) => [d, []]));
  for (const post of weekPosts) {
    if (post.scheduled_for) byDay.get(parisDay(post.scheduled_for))?.push(post);
  }

  const qs = (week: string) => {
    const next = new URLSearchParams();
    next.set("semaine", week);
    if (project) next.set("fil", project);
    if (platform) next.set("plateforme", platform);
    return `/social?${next.toString()}`;
  };
  const isCurrentWeek = monday === mondayOf(today);
  const loadError = weekRes.error ?? unscheduledRes.error;
  const filtered = project !== null || platform !== null;

  return (
    <div className="space-y-5">
      <RealtimeRefresh tables={["social_posts", "approvals"]} channel="social" />
      <PageHeader
        title="Réseaux sociaux"
        description="Calendrier éditorial et brouillons préparés par l'agent."
        actions={<PreparePostButton platforms={settingsPlatforms.length > 0 ? settingsPlatforms : platforms} />}
      />

      <p className="flex items-start gap-2 rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
        <InfoIcon className="mt-0.5 size-4 shrink-0" />
        Rien n&apos;est publié automatiquement. Approuve, copie le texte, publie-le toi-même, puis marque-le publié.
      </p>

      {loadError && <p className="text-sm text-destructive">Lecture impossible : {loadError.message}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1">
          <Button asChild variant="outline" size="icon" aria-label="Semaine précédente">
            <Link href={qs(addDays(monday, -7))}>
              <ChevronLeftIcon />
            </Link>
          </Button>
          <Button asChild variant="outline" size="icon" aria-label="Semaine suivante">
            <Link href={qs(addDays(monday, 7))}>
              <ChevronRightIcon />
            </Link>
          </Button>
          <span className="px-2 text-sm font-medium">
            {formatDate(monday)} – {formatDate(addDays(monday, 6), { year: "numeric" })}
          </span>
          {!isCurrentWeek && (
            <Button asChild variant="ghost" size="sm">
              <Link href={qs(mondayOf(today))}>Cette semaine</Link>
            </Button>
          )}
        </div>
        <SocialFilters platforms={platforms} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_15rem]">
        <section aria-label="Semaine" className="grid gap-2 xl:grid-cols-7">
          {days.map((day) => {
            const posts = byDay.get(day) ?? [];
            const isToday = day === today;
            return (
              <div
                key={day}
                className={cn(
                  "min-w-0 space-y-2 rounded-lg border p-2 xl:min-h-56",
                  isToday && "border-primary/60 bg-primary/5",
                  posts.length === 0 && "max-xl:flex max-xl:items-center max-xl:justify-between max-xl:space-y-0",
                )}
              >
                <p className={cn("text-xs font-medium capitalize", isToday ? "text-primary" : "text-muted-foreground")}>
                  {formatDate(day, { weekday: "short" })}
                </p>
                {posts.length === 0 ? (
                  <p className="text-xs text-muted-foreground/60">—</p>
                ) : (
                  posts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      approvalStatus={approvalByPost.get(post.id) ?? null}
                      platforms={platforms}
                    />
                  ))
                )}
              </div>
            );
          })}
        </section>

        <section aria-label="Non planifiés" className="min-w-0 space-y-2 rounded-lg border p-2">
          <p className="text-xs font-medium text-muted-foreground">Non planifiés ({unscheduled.length})</p>
          {unscheduled.length === 0 ? (
            <p className="p-2 text-xs text-muted-foreground">Aucun brouillon sans date.</p>
          ) : (
            unscheduled.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                approvalStatus={approvalByPost.get(post.id) ?? null}
                platforms={platforms}
              />
            ))
          )}
        </section>
      </div>

      {weekPosts.length === 0 && unscheduled.length === 0 && !loadError && (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {filtered
            ? "Aucun post pour ces filtres cette semaine."
            : "Aucun post cette semaine. L'agent prépare la semaine le dimanche à 18:00, ou utilise « Préparer un post »."}
        </p>
      )}
    </div>
  );
}
