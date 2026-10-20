import { z } from "zod";
import { getSessionOrThrow } from "@/lib/auth";
import { createUploadSignature } from "@/lib/cloudinary";

// Signature d'un envoi direct navigateur -> Cloudinary (livraison authentifiée).
// Le secret reste ici ; le navigateur ne reçoit que la signature, valable pour ce dossier et ce type.
const Body = z.object({ kind: z.enum(["meal", "book"]) });

export async function POST(request: Request) {
  try {
    await getSessionOrThrow();
  } catch {
    return Response.json({ error: "Non connecté" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Corps JSON attendu" }, { status: 400 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "kind doit valoir « meal » ou « book »" }, { status: 400 });
  }

  try {
    return Response.json(createUploadSignature(parsed.data.kind), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Cloudinary n'est pas configuré sur le serveur" }, { status: 500 });
  }
}
