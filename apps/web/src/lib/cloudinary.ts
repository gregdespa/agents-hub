import "server-only";
import { v2 as cloudinary } from "cloudinary";

// Cloudinary côté serveur uniquement : le secret d'API ne quitte jamais le serveur.
// Envoi direct navigateur -> Cloudinary avec une signature produite ici, en livraison « authenticated » :
// aucun lien public devinable, seule une URL signée (s--…--) donne accès au fichier.

export const UPLOAD_KINDS = {
  meal: { folder: "hapaxio/meals", resourceType: "image" },
  book: { folder: "hapaxio/books", resourceType: "raw" },
} as const;

export type UploadKind = keyof typeof UPLOAD_KINDS;
export type ResourceType = "image" | "raw";

export type UploadSignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  type: "authenticated";
  resourceType: ResourceType;
};

let configured = false;

function configure() {
  if (configured) return;
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud_name || !api_key || !api_secret) {
    throw new Error("CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY ou CLOUDINARY_API_SECRET manquant");
  }
  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
  configured = true;
}

// Paramètres signés : le navigateur doit renvoyer exactement folder, timestamp et type.
export function createUploadSignature(kind: UploadKind): UploadSignature {
  configure();
  const { folder, resourceType } = UPLOAD_KINDS[kind];
  const timestamp = Math.round(Date.now() / 1000);
  const type = "authenticated" as const;
  const signature = cloudinary.utils.api_sign_request({ folder, timestamp, type }, cloudinary.config().api_secret!);
  return {
    cloudName: cloudinary.config().cloud_name!,
    apiKey: cloudinary.config().api_key!,
    timestamp,
    signature,
    folder,
    type,
    resourceType,
  };
}

// Vérifie que la réponse d'envoi relayée par le navigateur vient bien de Cloudinary
// (signature calculée par Cloudinary sur public_id et version avec notre secret).
export function verifyUploadResponse(publicId: string, version: number | string, signature: string): boolean {
  configure();
  const utils = cloudinary.utils as unknown as {
    verify_api_response_signature?: (publicId: string, version: number | string, signature: string) => boolean;
  };
  if (typeof utils.verify_api_response_signature !== "function") return false;
  return utils.verify_api_response_signature(publicId, version, signature);
}

export function isInFolder(publicId: string, kind: UploadKind): boolean {
  const folder = UPLOAD_KINDS[kind].folder;
  return publicId.startsWith(`${folder}/`) && !publicId.includes("..") && /^[\w\-./]+$/.test(publicId);
}

// Les photos HEIC (iPhone) sont livrées en JPEG pour être lisibles partout (navigateur et agent nutrition).
function deliveryFormat(format: string | null | undefined): string | undefined {
  if (!format) return undefined;
  const f = format.toLowerCase();
  return f === "heic" || f === "heif" ? "jpg" : f;
}

// URL signée stockée en base (meals.photo_url, books.source_file_url) et lue par les agents :
// https://res.cloudinary.com/<cloud>/<image|raw>/authenticated/s--…--/v<version>/<public_id>.<format>
export function signedDeliveryUrl(
  publicId: string,
  version: number | string,
  format: string | null | undefined,
  resourceType: ResourceType = "image",
): string {
  configure();
  return cloudinary.url(publicId, {
    resource_type: resourceType,
    type: "authenticated",
    sign_url: true,
    secure: true,
    version,
    // Pour un fichier raw, l'extension fait déjà partie du public_id.
    format: resourceType === "image" ? deliveryFormat(format) : undefined,
  });
}

// Retrouve le public_id d'une URL de livraison signée (pour supprimer le fichier d'un livre).
export function publicIdFromDeliveryUrl(url: string): { publicId: string; resourceType: ResourceType } | null {
  const m = url.match(
    /^https:\/\/res\.cloudinary\.com\/[^/]+\/(image|raw)\/authenticated\/(?:s--[\w-]+--\/)?(?:v\d+\/)?(.+)$/,
  );
  if (!m) return null;
  const resourceType = m[1] as ResourceType;
  let publicId = decodeURIComponent(m[2].split("?")[0]);
  if (resourceType === "image") publicId = publicId.replace(/\.[a-z0-9]+$/i, "");
  return { publicId, resourceType };
}

// Suppression du fichier (données de santé : rien ne doit rester après suppression du repas).
// Au mieux : une erreur Cloudinary n'empêche pas la suppression de la ligne.
export async function destroyAsset(publicId: string, resourceType: ResourceType = "image"): Promise<boolean> {
  try {
    configure();
    const res = await cloudinary.uploader.destroy(publicId, {
      type: "authenticated",
      resource_type: resourceType,
      invalidate: true,
    });
    return res?.result === "ok" || res?.result === "not found";
  } catch {
    return false;
  }
}

export type ServerUpload = { publicId: string; version: number; format: string | null; url: string };

// Envoi depuis le serveur (photo reçue par le bot Telegram) : même dossier et même livraison
// authentifiée que les envois du navigateur, et la même URL signée en retour.
export async function uploadImageFromServer(kind: "meal", data: Buffer): Promise<ServerUpload> {
  configure();
  const { folder, resourceType } = UPLOAD_KINDS[kind];
  const result = await new Promise<{ public_id: string; version: number; format?: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, type: "authenticated", resource_type: resourceType, timeout: 60_000 },
      (error, res) => {
        if (error || !res) reject(new Error(error?.message ?? "Envoi Cloudinary impossible"));
        else resolve(res);
      },
    );
    stream.end(data);
  });
  const format = result.format ?? null;
  return {
    publicId: result.public_id,
    version: result.version,
    format,
    url: signedDeliveryUrl(result.public_id, result.version, format, resourceType),
  };
}
