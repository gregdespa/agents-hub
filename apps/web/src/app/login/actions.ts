"use server";

import { createClient } from "@/lib/supabase/server";

export type LoginState = { sent: boolean; error?: string };

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) return { sent: false, error: "Adresse e-mail requise." };

  // Un seul compte autorisé. Même réponse dans tous les cas pour ne rien révéler.
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (owner && email === owner) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/auth/callback`,
      },
    });
    if (error && error.status !== 422) {
      return { sent: false, error: "Envoi impossible pour le moment. Réessaie dans une minute." };
    }
  }
  return { sent: true };
}
