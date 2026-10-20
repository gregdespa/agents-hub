"use client";

import { useState, useTransition } from "react";
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  Loader2Icon,
  SendIcon,
  TriangleAlertIcon,
  Undo2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { APPROVAL_STATUS_LABELS, POST_PROJECT_LABELS, POST_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { ApprovalStatus, PostProject, SocialPostRow } from "@hapaxio/shared/database";
import {
  approvePost,
  markPublished,
  reopenPost,
  savePost,
  setAutoPublish,
  type PostFields,
} from "@/app/(app)/social/actions";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { LANGUAGE_LABELS, platformLabel } from "@/lib/settings";
import { isoToParisLocal } from "./paris-time";
import { charLimit } from "./platforms";

type Props = {
  post: SocialPostRow;
  approvalStatus: ApprovalStatus | null;
  platforms: string[];
  onClose: () => void;
};

// Contenu de la feuille d'édition d'un post (monté seulement quand la feuille est ouverte).
export function PostEditor({ post, approvalStatus, platforms, onClose }: Props) {
  const initial: Required<PostFields> = {
    draft_md: post.draft_md,
    platform: post.platform,
    project: post.project,
    language: post.language,
    scheduled_local: isoToParisLocal(post.scheduled_for),
  };
  const [form, setForm] = useState(initial);
  const [publishUrl, setPublishUrl] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const limit = charLimit(form.platform);
  const length = form.draft_md.length;
  const over = limit !== null && length > limit;
  const platformOptions = platforms.includes(form.platform) ? platforms : [...platforms, form.platform];
  const published = post.status === "published";
  const [autoPublish, setAutoPublishState] = useState(post.auto_publish);
  // Case visible pour un post LinkedIn approuvé (ou déjà coché), tant qu'il n'est pas publié.
  const showAutoPublish = post.platform === "linkedin" && !published && (post.status === "approved" || autoPublish);
  // Heure d'ouverture de la feuille (lue une fois : le rendu reste pur).
  const [openedAt] = useState(() => Date.now());
  const scheduledPast = post.scheduled_for !== null && new Date(post.scheduled_for).getTime() <= openedAt;
  const autoPublishBlocker = autoPublish
    ? null
    : dirty
      ? "Enregistre d'abord tes modifications."
      : !post.scheduled_for
        ? "Indique une date de publication et enregistre."
        : null;

  function toggleAutoPublish(enabled: boolean) {
    setError(null);
    startTransition(async () => {
      const res = await setAutoPublish(post.id, enabled);
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      setAutoPublishState(enabled);
      toast.success(enabled ? "Publication automatique activée" : "Publication automatique annulée");
    });
  }

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string, close = false) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(success);
      if (close) onClose();
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(form.draft_md);
      toast.success("Texte copié");
    } catch {
      toast.error("Copie impossible : sélectionne le texte à la main");
    }
  }

  return (
    <>
      <SheetHeader className="border-b pr-12">
        <SheetTitle className="flex flex-wrap items-center gap-2">
          {POST_PROJECT_LABELS[post.project]} · {platformLabel(post.platform)}
          <Badge variant={post.status === "approved" ? "default" : post.status === "published" ? "secondary" : "outline"}>
            {POST_STATUS_LABELS[post.status]}
          </Badge>
        </SheetTitle>
        <SheetDescription>
          {autoPublish && !published
            ? "Publication automatique sur LinkedIn activée pour ce post."
            : "Rien n'est publié sans ton accord : copie le texte et publie-le toi-même, ou active la publication automatique (LinkedIn, post approuvé)."}
        </SheetDescription>
      </SheetHeader>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <section className="space-y-1.5 rounded-lg border bg-muted/30 p-3">
          <p className="text-xs font-medium text-muted-foreground">Fait vérifiable à l&apos;origine du post</p>
          {post.source_facts?.trim() ? (
            <p className="text-sm break-words whitespace-pre-wrap">{post.source_facts}</p>
          ) : (
            <p className="flex items-center gap-1.5 text-sm text-destructive">
              <TriangleAlertIcon className="size-4 shrink-0" />
              Aucun fait source indiqué : vérifie chaque affirmation avant de publier.
            </p>
          )}
          {post.media_url && (
            <a
              href={post.media_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs underline underline-offset-2"
            >
              Média associé <ExternalLinkIcon className="size-3" />
            </a>
          )}
        </section>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="post-project">Fil</Label>
            <Select value={form.project} onValueChange={(v) => setForm({ ...form, project: v as PostProject })}>
              <SelectTrigger id="post-project" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(POST_PROJECT_LABELS) as PostProject[]).map((p) => (
                  <SelectItem key={p} value={p}>
                    {POST_PROJECT_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="post-platform">Plateforme</Label>
            <Select value={form.platform} onValueChange={(v) => setForm({ ...form, platform: v })}>
              <SelectTrigger id="post-platform" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {platformOptions.map((p) => (
                  <SelectItem key={p} value={p}>
                    {platformLabel(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="post-language">Langue</Label>
            <Select value={form.language} onValueChange={(v) => setForm({ ...form, language: v as "fr" | "en" })}>
              <SelectTrigger id="post-language" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fr">{LANGUAGE_LABELS.fr}</SelectItem>
                <SelectItem value="en">{LANGUAGE_LABELS.en}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2 min-w-0 space-y-1.5 sm:col-span-1">
            <Label htmlFor="post-schedule">Planifié le (Paris)</Label>
            <Input
              id="post-schedule"
              type="datetime-local"
              value={form.scheduled_local}
              onChange={(e) => setForm({ ...form, scheduled_local: e.target.value })}
            />
            {form.scheduled_local && (
              <button
                type="button"
                className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                onClick={() => setForm({ ...form, scheduled_local: "" })}
              >
                Retirer la date
              </button>
            )}
          </div>
        </div>

        <Tabs defaultValue="edit">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="edit">Texte</TabsTrigger>
              <TabsTrigger value="preview">Aperçu</TabsTrigger>
            </TabsList>
            <span className={cn("text-xs tabular-nums", over ? "font-medium text-destructive" : "text-muted-foreground")}>
              {length.toLocaleString("fr-FR")}
              {limit !== null && ` / ${limit.toLocaleString("fr-FR")}`} caractères
            </span>
          </div>
          <TabsContent value="edit">
            <Textarea
              aria-label="Texte du post"
              aria-invalid={over || undefined}
              className="field-sizing-fixed h-72 resize-y"
              value={form.draft_md}
              onChange={(e) => setForm({ ...form, draft_md: e.target.value })}
            />
          </TabsContent>
          <TabsContent value="preview">
            <div className="max-h-96 min-h-40 overflow-y-auto rounded-lg border p-3">
              <Markdown>{form.draft_md}</Markdown>
            </div>
          </TabsContent>
        </Tabs>

        {approvalStatus && (
          <p className="text-xs text-muted-foreground">Validation liée : {APPROVAL_STATUS_LABELS[approvalStatus]}</p>
        )}

        {published && post.published_url && (
          <a
            href={post.published_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1 text-sm underline underline-offset-2"
          >
            <span className="truncate">{post.published_url}</span>
            <ExternalLinkIcon className="size-3.5 shrink-0" />
          </a>
        )}

        {publishing && !published && (
          <div className="space-y-2 rounded-lg border p-3">
            <Label htmlFor="post-published-url">Lien du post publié</Label>
            <div className="flex gap-2">
              <Input
                id="post-published-url"
                type="url"
                inputMode="url"
                placeholder="https://www.linkedin.com/posts/…"
                value={publishUrl}
                onChange={(e) => setPublishUrl(e.target.value)}
              />
              <Button
                type="button"
                disabled={pending || publishUrl.trim() === ""}
                onClick={() => run(() => markPublished(post.id, publishUrl), "Post marqué publié", true)}
              >
                Valider
              </Button>
            </div>
          </div>
        )}

        {showAutoPublish && (
          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex items-start gap-3">
              <Checkbox
                id="post-auto-publish"
                className="mt-0.5"
                checked={autoPublish}
                disabled={pending || autoPublishBlocker !== null}
                onCheckedChange={(v) => toggleAutoPublish(v === true)}
              />
              <div className="min-w-0 space-y-1">
                <Label htmlFor="post-auto-publish" className="leading-snug">
                  Publier automatiquement sur LinkedIn à l&apos;heure prévue
                </Label>
                <p className="text-xs text-muted-foreground">
                  L&apos;agent Réseaux sociaux publiera le texte enregistré, tel quel et sans autre validation, sur ton
                  compte LinkedIn
                  {post.scheduled_for ? ` peu après le ${formatDateTime(post.scheduled_for)} (heure de Paris)` : " à la date prévue"}
                  . Décoche pour annuler tant que le post n&apos;est pas publié.
                </p>
                {autoPublishBlocker && <p className="text-xs text-destructive">{autoPublishBlocker}</p>}
                {!autoPublishBlocker && scheduledPast && (
                  <p className="text-xs text-destructive">
                    L&apos;heure prévue est passée : {autoPublish ? "la publication part" : "si tu coches, la publication partira"} au
                    prochain passage (10 minutes au plus).
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>

      <div className="flex flex-wrap gap-2 border-t p-4">
        <Button type="button" variant="outline" onClick={copy}>
          <CopyIcon />
          Copier
        </Button>
        {!published && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setPublishing((v) => !v)}
            aria-expanded={publishing}
          >
            <SendIcon />
            Marquer publié
          </Button>
        )}
        {post.status !== "draft" && (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => run(() => reopenPost(post.id), "Repassé en brouillon")}>
            <Undo2Icon />
            Repasser en brouillon
          </Button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={!dirty || pending}
            onClick={() => run(() => savePost(post.id, form), "Brouillon enregistré")}
          >
            {pending && <Loader2Icon className="animate-spin" />}
            Enregistrer
          </Button>
          {post.status === "draft" && (
            <Button
              type="button"
              disabled={pending}
              onClick={() => run(() => approvePost(post.id, form), "Post approuvé", true)}
            >
              <CheckIcon />
              Approuver
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
