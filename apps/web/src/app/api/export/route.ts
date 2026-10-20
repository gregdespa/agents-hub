import type { TableName } from "@hapaxio/shared/database";
import { todayParis } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

// Export complet des données de l'utilisateur (spec, Sécurité : export et suppression).
// Client lié à la session : la RLS limite chaque table au propriétaire.

const TABLES: TableName[] = [
  "settings",
  "goals",
  "agents",
  "agent_runs",
  "briefings",
  "tasks",
  "approvals",
  "notifications",
  "leads",
  "job_offers",
  "social_posts",
  "meals",
  "workouts",
  "body_metrics",
  "books",
  "book_notes",
  "news_items",
  "fire_requests",
];

const PAGE = 1000;

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Non connecté" }, { status: 401 });

  const tables: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    const rows: unknown[] = [];
    // Pagination : PostgREST plafonne le nombre de lignes par requête.
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) {
        return Response.json({ error: `Lecture de ${table} impossible : ${error.message}` }, { status: 500 });
      }
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    tables[table] = rows;
  }

  const body = JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      note: "Les photos de repas sont stockées sur Cloudinary : seuls leurs liens figurent ici.",
      tables,
    },
    null,
    2,
  );

  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="hapaxio-export-${todayParis()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
