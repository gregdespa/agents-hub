import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@hapaxio/shared/database";

// Client navigateur (Realtime, lectures légères). Clé publique uniquement, RLS appliquée.
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
