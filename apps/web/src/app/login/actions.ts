"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { error?: string };

const PIN_RE = /^\d{4,8}$/;
const UNAVAILABLE = "Connexion impossible pour le moment.";

// Connexion par code PIN. La base vérifie le code haché et bloque après trop d'erreurs (public.pin_login).
// Code bon : la session du propriétaire s'ouvre sans e-mail, par un lien magique généré puis vérifié ici.
// Clé secrète Supabase utilisée avant toute session : seulement pour ces appels.
export async function loginWithPin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const pin = String(formData.get("pin") ?? "").trim();
  if (!PIN_RE.test(pin)) return { error: "Code incorrect." };

  const admin = createAdminClient();
  const { data: verdict, error } = await admin.rpc("pin_login", { p_pin: pin });
  if (error) return { error: UNAVAILABLE };
  if (verdict === "locked") return { error: "Trop d'essais : connexion bloquée pour un moment." };
  if (verdict === "disabled") return { error: "Aucun code n'est défini." };
  if (verdict !== "ok") return { error: "Code incorrect." };

  const { data: email } = await admin.rpc("owner_email");
  if (!email) return { error: UNAVAILABLE };
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) return { error: UNAVAILABLE };

  const supabase = await createClient();
  const { error: sessionError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (sessionError) return { error: UNAVAILABLE };

  redirect("/today");
}
