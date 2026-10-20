"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { POST_PROJECT_LABELS } from "@hapaxio/shared/constants";
import type { Json, SocialPostRow } from "@hapaxio/shared/database";
import { parisLocalToIso } from "@/components/social/paris-time";
import { getSessionOrThrow } from "@/lib/auth";
import { requestFire } from "@/lib/fire";
import { firstIssue } from "@/lib/settings";

export type ActionResult = { ok: true } | { ok: false; error: string };
export type FireResult =
  | { ok: true; status: "sent" | "pending" | "coalesced"; message: string }
  | { ok: false; error: string };

type Supabase = Awaited<ReturnType<typeof getSessionOrThrow>>["supabase"];

const uuid = z.uuid();
const AUTO_PUBLISH_PLATFORM = "linkedin";

const postFieldsSchema = z.object({
  draft_md: z
    .string()
    .trim()
    .min(1, { error: "Le texte est vide" })
    .max(20_000, { error: "Texte trop long" }),
  platform: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_.-]{0,30}$/, { error: "Plateforme invalide" }),
  project: z.enum(["shakeup", "hapaxio", "perso"], { error: "Fil invalide" }),
  language: z.enum(["fr", "en"], { error: "Langue invalide" }),
  // Saisie datetime-local en heure de Paris, ou vide (non planifié).
  scheduled_local: z.string(),
});
export type PostFields = z.input<typeof postFieldsSchema>;

function parseFields(input: unknown) {
  const parsed = postFieldsSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: firstIssue(parsed.error) };
  const { scheduled_local, ...rest } = parsed.data;
  let scheduled_for: string | null = null;
  if (scheduled_local.trim() !== "") {
    scheduled_for = parisLocalToIso(scheduled_local.trim());
    if (!scheduled_for) return { ok: false as const, error: "Date de planification invalide" };
  }
  // La publication automatique n'existe que pour LinkedIn, à une date donnée : sinon elle est retirée.
  const autoPublishAllowed = rest.platform === AUTO_PUBLISH_PLATFORM && scheduled_for !== null;
  return {
    ok: true as const,
    update: { ...rest, scheduled_for, ...(autoPublishAllowed ? {} : { auto_publish: false }) },
  };
}

function revalidate() {
  revalidatePath("/social");
  revalidatePath("/inbox");
}

export async function savePost(id: string, input: unknown): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Post introuvable" };
  const fields = parseFields(input);
  if (!fields.ok) return fields;
  const { error } = await supabase.from("social_posts").update(fields.update).eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidate();
  return { ok: true };
}

// Valide les approvals en attente liées au post (ref_table = social_posts).
// « edited » si le texte a changé depuis la proposition de l'agent.
async function decideLinkedApprovals(supabase: Supabase, post: Pick<SocialPostRow, "id" | "platform" | "draft_md">) {
  const { data: approvals, error } = await supabase
    .from("approvals")
    .select("id, payload")
    .eq("ref_table", "social_posts")
    .eq("ref_id", post.id)
    .eq("status", "pending");
  if (error) return error.message;

  const decidedAt = new Date().toISOString();
  for (const approval of approvals ?? []) {
    const payload =
      approval.payload && typeof approval.payload === "object" && !Array.isArray(approval.payload)
        ? approval.payload
        : {};
    const edited = typeof payload.text === "string" && payload.text.trim() !== post.draft_md.trim();
    const { error: updateError } = await supabase
      .from("approvals")
      .update({
        status: edited ? "edited" : "approved",
        decided_at: decidedAt,
        payload: { ...payload, platform: post.platform, text: post.draft_md } as Json,
      })
      .eq("id", approval.id);
    if (updateError) return updateError.message;
  }
  return null;
}

export async function approvePost(id: string, input: unknown): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Post introuvable" };
  const fields = parseFields(input);
  if (!fields.ok) return fields;

  const { data: post, error } = await supabase
    .from("social_posts")
    .update({ ...fields.update, status: "approved" })
    .eq("id", id)
    .neq("status", "published")
    .select("id, platform, draft_md")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!post) return { ok: false, error: "Post introuvable ou déjà publié" };

  const approvalError = await decideLinkedApprovals(supabase, post);
  revalidate();
  if (approvalError) return { ok: false, error: `Post approuvé, mais validation liée non mise à jour : ${approvalError}` };
  return { ok: true };
}

const publishedUrlSchema = z.url({ protocol: /^https?$/, error: "Lien de publication invalide (http ou https)" });

export async function markPublished(id: string, url: string): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Post introuvable" };
  const parsed = publishedUrlSchema.safeParse(url.trim());
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const { data: post, error } = await supabase
    .from("social_posts")
    .update({ status: "published", published_url: parsed.data })
    .eq("id", id)
    .select("id, platform, draft_md")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!post) return { ok: false, error: "Post introuvable" };

  // Publier vaut validation : une demande encore en attente dans /inbox est close.
  const approvalError = await decideLinkedApprovals(supabase, post);
  revalidate();
  if (approvalError) return { ok: false, error: `Post marqué publié, mais validation liée non mise à jour : ${approvalError}` };
  return { ok: true };
}

// Repasse un post approuvé ou publié en brouillon (erreur de manipulation).
export async function reopenPost(id: string): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Post introuvable" };
  // Un brouillon ne peut pas être publié automatiquement (contrainte social_posts_auto_publish_approved).
  const { error } = await supabase
    .from("social_posts")
    .update({ status: "draft", published_url: null, auto_publish: false })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidate();
  return { ok: true };
}

// Publication LinkedIn opt-in, post par post (spec, Réseaux sociaux) : l'agent social ne publie que les
// posts approuvés dont auto_publish = true, à l'heure prévue. Décochable tant que le post n'est pas publié.
export async function setAutoPublish(id: string, enabled: boolean): Promise<ActionResult> {
  const { supabase } = await getSessionOrThrow();
  if (!uuid.safeParse(id).success || typeof enabled !== "boolean") return { ok: false, error: "Requête invalide" };

  const { data: post, error: readError } = await supabase
    .from("social_posts")
    .select("platform, status, scheduled_for, published_url")
    .eq("id", id)
    .maybeSingle();
  if (readError) return { ok: false, error: readError.message };
  if (!post) return { ok: false, error: "Post introuvable" };
  if (post.status === "published" || post.published_url) return { ok: false, error: "Post déjà publié" };

  if (enabled) {
    if (post.platform !== AUTO_PUBLISH_PLATFORM) return { ok: false, error: "Publication automatique : LinkedIn uniquement" };
    if (post.status !== "approved") return { ok: false, error: "Approuve le post avant d'activer la publication" };
    if (!post.scheduled_for) return { ok: false, error: "Indique une date de publication et enregistre" };
  }

  const { data, error } = await supabase
    .from("social_posts")
    .update({ auto_publish: enabled })
    .eq("id", id)
    .neq("status", "published")
    .is("published_url", null)
    .in("status", enabled ? ["approved"] : ["draft", "approved"])
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Le post a changé entre-temps : recharge la page" };
  revalidate();
  return { ok: true };
}

const prepareSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(3, { error: "Décris le sujet en quelques mots" })
    .max(2000, { error: "Sujet trop long (2000 caractères au plus)" }),
  project: z.enum(["shakeup", "hapaxio", "perso"]).nullable(),
  platform: z.string().trim().toLowerCase().max(32).nullable(),
});

export async function preparePost(input: unknown): Promise<FireResult> {
  const { supabase } = await getSessionOrThrow();
  const parsed = prepareSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { subject, project, platform } = parsed.data;

  const lines = [
    "Prépare un brouillon de post (social_posts, status=draft) et son approval (kind=post). Ne publie rien.",
    project ? `Fil : ${project} (${POST_PROJECT_LABELS[project]})` : "Fil : à choisir selon le sujet",
    platform ? `Plateforme : ${platform}` : "Plateforme : la première de settings.social_platforms",
    `Sujet : ${subject}`,
  ];
  const outcome = await requestFire(supabase, "social", lines.join("\n"));
  revalidate();

  switch (outcome.status) {
    case "sent":
      return { ok: true, status: "sent", message: "Demande envoyée : le brouillon arrivera dans quelques minutes." };
    case "coalesced":
      return { ok: true, status: "coalesced", message: "Une demande récente est déjà en cours." };
    case "pending":
      return { ok: true, status: "pending", message: `Demande en attente : ${outcome.reason}` };
    case "failed":
      return { ok: false, error: `Échec du déclenchement : ${outcome.reason}` };
    case "refused":
      return { ok: false, error: outcome.reason };
  }
}
