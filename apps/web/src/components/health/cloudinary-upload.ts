// Envoi direct navigateur -> Cloudinary, signé par POST /api/upload-signature (partagé avec /library).
// Aucun secret ici : seulement la signature, valable pour un dossier et la livraison « authenticated ».

export type UploadedAsset = {
  publicId: string;
  version: number;
  format: string | null;
  signature: string;
  resourceType: "image" | "raw";
  bytes: number;
};

type SignatureResponse = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  type: "authenticated";
  resourceType?: "image" | "raw";
};

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export async function uploadToCloudinary(file: Blob, kind: "meal" | "book", filename?: string): Promise<UploadedAsset> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Fichier trop lourd (10 Mo au maximum).");

  const sigRes = await fetch("/api/upload-signature", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind }),
  });
  const sig = (await sigRes.json().catch(() => null)) as (SignatureResponse & { error?: string }) | null;
  if (!sigRes.ok || !sig || sig.error) throw new Error(sig?.error ?? "Signature d'envoi refusée.");

  const resourceType = sig.resourceType ?? (kind === "book" ? "raw" : "image");
  const form = new FormData();
  form.append("file", file, filename);
  form.append("api_key", sig.apiKey);
  form.append("timestamp", String(sig.timestamp));
  form.append("signature", sig.signature);
  form.append("folder", sig.folder);
  form.append("type", sig.type);

  const upRes = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/${resourceType}/upload`, {
    method: "POST",
    body: form,
  });
  const data = (await upRes.json().catch(() => null)) as {
    public_id?: string;
    version?: number;
    format?: string;
    signature?: string;
    bytes?: number;
    error?: { message?: string };
  } | null;
  if (!upRes.ok || !data?.public_id || !data.version || !data.signature) {
    throw new Error(data?.error?.message ? `Cloudinary : ${data.error.message}` : "Envoi vers Cloudinary impossible.");
  }
  return {
    publicId: data.public_id,
    version: data.version,
    format: data.format ?? null,
    signature: data.signature,
    resourceType,
    bytes: data.bytes ?? file.size,
  };
}

// Réduit une photo trop lourde avant l'envoi (téléphone, réseau mobile). En cas d'échec, envoie l'original.
export async function shrinkImage(file: File, maxSide = 2048, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.size < 2.5 * 1024 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}
