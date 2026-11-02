import "server-only";
import type Anthropic from "@anthropic-ai/sdk";

// Outil « fetch_file » : le serveur télécharge une photo de repas ou un fichier de livre stocké sur
// Cloudinary (URL signée lue en base) et le remet au modèle (image, PDF ou texte).
// Seules les URL du compte Cloudinary de hapaxio sont acceptées : l'outil ne sert pas à naviguer.

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 200_000;
const TIMEOUT_MS = 20_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export type FileContent = Anthropic.Beta.BetaToolResultBlockParam["content"];

export function allowedFileUrl(raw: string, cloudName = process.env.CLOUDINARY_CLOUD_NAME): boolean {
  if (!cloudName) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.hostname === "res.cloudinary.com" && url.pathname.startsWith(`/${cloudName}/`);
}

function kindOf(contentType: string, pathname: string): "image" | "pdf" | "text" | null {
  const type = contentType.split(";")[0].trim().toLowerCase();
  const ext = pathname.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if ((IMAGE_TYPES as readonly string[]).includes(type) || ["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) {
    return "image";
  }
  if (type === "application/pdf" || ext === "pdf") return "pdf";
  if (type.startsWith("text/") || ["txt", "md", "markdown", "csv"].includes(ext)) return "text";
  return null;
}

function imageType(contentType: string, pathname: string): ImageType {
  const type = contentType.split(";")[0].trim().toLowerCase();
  if ((IMAGE_TYPES as readonly string[]).includes(type)) return type as ImageType;
  const ext = pathname.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return ext === "png" ? "image/png" : ext === "gif" ? "image/gif" : ext === "webp" ? "image/webp" : "image/jpeg";
}

export async function fetchFile(rawUrl: string): Promise<{ ok: boolean; content: FileContent }> {
  if (!allowedFileUrl(rawUrl)) {
    return { ok: false, content: "URL refusée : seuls les fichiers Cloudinary de hapaxio (photo_url, source_file_url) sont lisibles." };
  }
  const url = new URL(rawUrl);
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    return { ok: false, content: `Téléchargement impossible : ${err instanceof Error ? err.message : String(err)}` };
  }
  if (!res.ok) return { ok: false, content: `Téléchargement refusé (HTTP ${res.status}) : URL expirée ou fichier supprimé.` };

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) return { ok: false, content: "Fichier trop volumineux (20 Mo au plus)." };

  const contentType = res.headers.get("content-type") ?? "";
  switch (kindOf(contentType, url.pathname)) {
    case "image":
      return {
        ok: true,
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: imageType(contentType, url.pathname), data: buffer.toString("base64") },
          },
        ],
      };
    case "pdf":
      return {
        ok: true,
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: buffer.toString("base64") } },
        ],
      };
    case "text": {
      const text = buffer.toString("utf8");
      const cut = text.length > MAX_TEXT_CHARS;
      return {
        ok: true,
        content: cut ? `${text.slice(0, MAX_TEXT_CHARS)}\n\n(texte tronqué à ${MAX_TEXT_CHARS} caractères)` : text,
      };
    }
    default:
      return { ok: false, content: `Format non lisible (${contentType || "inconnu"}) : image, PDF ou texte seulement.` };
  }
}
