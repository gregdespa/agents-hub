"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionOrThrow } from "@/lib/auth";
import { destroyAsset, isInFolder, publicIdFromDeliveryUrl, signedDeliveryUrl, verifyUploadResponse } from "@/lib/cloudinary";
import { requestFire } from "@/lib/fire";
import { todayParis } from "@/lib/format";
import { applyReview } from "@/lib/review";
import { toFireSummary, type ActionResult } from "@/components/health/action-result";

function fail(error: unknown, fallback = "Opération impossible"): ActionResult {
  if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Saisie invalide" };
  return { ok: false, error: error instanceof Error ? error.message : fallback };
}

const ALLOWED_EXTENSIONS = /\.(pdf|txt|md|markdown|epub)$/i;

const BookFile = z.object({
  publicId: z.string().min(1).max(300),
  version: z.number().int().positive(),
  signature: z.string().min(10).max(128),
});

const AddBookInput = z.object({
  title: z.string().trim().min(1, "Titre requis").max(300),
  author: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(5000).optional(),
  file: BookFile.optional(),
});

export async function addBook(input: z.input<typeof AddBookInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const data = AddBookInput.parse(input);

    let sourceFileUrl: string | null = null;
    if (data.file) {
      const { publicId, version, signature } = data.file;
      // Pour un fichier raw, Cloudinary garde l'extension dans le public_id.
      const hasExtension = /\.[a-z0-9]{1,8}$/i.test(publicId);
      if (!isInFolder(publicId, "book") || (hasExtension && !ALLOWED_EXTENSIONS.test(publicId))) {
        return { ok: false, error: "Fichier refusé (PDF ou texte attendu)" };
      }
      if (!verifyUploadResponse(publicId, version, signature)) return { ok: false, error: "Envoi Cloudinary non reconnu" };
      sourceFileUrl = signedDeliveryUrl(publicId, version, null, "raw");
    }

    const { data: book, error } = await supabase
      .from("books")
      .insert({
        title: data.title,
        author: data.author || null,
        user_notes: data.notes || null,
        source_file_url: sourceFileUrl,
      })
      .select("id, title")
      .single();
    if (error || !book) return { ok: false, error: error?.message ?? "Enregistrement impossible" };

    const outcome = await requestFire(supabase, "livres", `Nouveau livre à ficher : ${book.id} — ${book.title}`);
    revalidatePath("/library");
    return { ok: true, fire: toFireSummary(outcome) };
  } catch (err) {
    return fail(err);
  }
}

const StatusInput = z.object({ id: z.uuid(), status: z.enum(["to_read", "reading", "done"]) });

export async function updateBookStatus(input: z.input<typeof StatusInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const { id, status } = StatusInput.parse(input);
    const { error } = await supabase.from("books").update({ status }).eq("id", id);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/library");
    revalidatePath(`/library/${id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteBook(id: string): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const bookId = z.uuid().parse(id);
    const { data: book } = await supabase.from("books").select("source_file_url").eq("id", bookId).maybeSingle();
    // book_notes est supprimé en cascade.
    const { error } = await supabase.from("books").delete().eq("id", bookId);
    if (error) return { ok: false, error: error.message };
    const asset = book?.source_file_url ? publicIdFromDeliveryUrl(book.source_file_url) : null;
    if (asset && asset.publicId.startsWith("hapaxio/books/")) await destroyAsset(asset.publicId, asset.resourceType);
    revalidatePath("/library");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

const ReviewInput = z.object({ bookId: z.uuid(), questionId: z.string().min(1).max(100), knew: z.boolean() });

// Révision espacée : met à jour box et next_review_at de la question dans book_notes.quiz.
export async function reviewQuizItem(input: z.input<typeof ReviewInput>): Promise<ActionResult> {
  try {
    const { supabase } = await getSessionOrThrow();
    const { bookId, questionId, knew } = ReviewInput.parse(input);
    const { data: note, error: readError } = await supabase
      .from("book_notes")
      .select("id, quiz")
      .eq("book_id", bookId)
      .maybeSingle();
    if (readError) return { ok: false, error: readError.message };
    if (!note) return { ok: false, error: "Fiche introuvable" };

    const quiz = applyReview(note.quiz, questionId, knew, todayParis());
    if (!quiz) return { ok: false, error: "Question introuvable" };

    const { error } = await supabase
      .from("book_notes")
      .update({ quiz: quiz as typeof note.quiz })
      .eq("id", note.id);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/library");
    revalidatePath(`/library/${bookId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
