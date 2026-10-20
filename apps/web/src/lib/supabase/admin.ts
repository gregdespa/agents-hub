import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@hapaxio/shared/database";

// Clé secrète : contourne la RLS. Réservé aux routes sans session (cron, ingestion signée).
// Ne jamais l'utiliser pour une requête déclenchée par le navigateur.
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY manquant");
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
