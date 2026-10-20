import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { bearerMatches } from "@/lib/secrets";
import { createAdminClient } from "@/lib/supabase/admin";

// Plan B (spec, Risques) : accès des routines par HTTPS signé si le connecteur Supabase
// n'est pas disponible. Authorization: Bearer <INGEST_SECRET>. Lecture, insertion ou mise à jour,
// jamais de suppression, sur une liste blanche de tables. owner_id est toujours forcé au propriétaire.
// Mode d'emploi pour les routines : routines/common-rules.md.

const MAX_BODY_BYTES = 256 * 1024;
const MAX_ROWS = 50;

const INSERT_TABLES = [
  "agent_runs",
  "briefings",
  "tasks",
  "approvals",
  "notifications",
  "leads",
  "job_offers",
  "social_posts",
  "workouts",
  "book_notes",
  "news_items",
] as const;
const UPDATE_TABLES = [...INSERT_TABLES, "meals"] as const;
// Lecture : tout ce qu'une routine doit consulter (règle commune n°1), sauf la file interne fire_requests.
const SELECT_TABLES = [...UPDATE_TABLES, "settings", "goals", "agents", "body_metrics", "books"] as const;
const MAX_SELECT = 200;

// Colonnes qu'un agent ne doit jamais écrire : identité de la ligne, décisions de l'utilisateur,
// publication. Une routine manipulée par un contenu externe ne peut donc ni approuver ni publier.
const ALWAYS_FORBIDDEN = ["id", "owner_id", "created_at"];
const FORBIDDEN_BY_TABLE: Partial<Record<string, string[]>> = {
  approvals: ["status", "decided_at", "decision_note"],
  social_posts: ["status", "published_url", "auto_publish"],
  meals: ["user_correction", "photo_url", "photo_public_id", "eaten_at"],
};
// En mise à jour : on ne déplace pas un brouillon vers une autre ligne.
const FORBIDDEN_ON_UPDATE: Partial<Record<string, string[]>> = {
  approvals: ["kind", "ref_table", "ref_id"],
};
// Statut initial accepté à l'insertion (les prompts l'écrivent explicitement).
const INITIAL_STATUS: Partial<Record<string, string>> = { approvals: "pending", social_posts: "draft" };
// Un agent ne modifie que ce que Grégoire n'a pas encore validé.
const EDITABLE_ONLY_WHEN: Partial<Record<string, string>> = { approvals: "pending", social_posts: "draft" };

// Déduplication par la base (règle commune n°7) : un doublon d'URL est ignoré, pas une erreur.
const DEDUP_ON_URL = new Set<string>(["news_items", "job_offers"]);

const Values = z.record(z.string().regex(/^[a-z][a-z0-9_]*$/, "Nom de colonne invalide"), z.unknown());

const Column = z.string().regex(/^[a-z][a-z0-9_]*$/, "Nom de colonne invalide");
const Scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const Body = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("select"),
    table: z.enum(SELECT_TABLES),
    filters: z
      .array(z.object({ column: Column, op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "is"]), value: Scalar }))
      .max(10)
      .default([]),
    order: z.object({ column: Column, ascending: z.boolean().default(false) }).optional(),
    limit: z.number().int().min(1).max(MAX_SELECT).default(50),
  }),
  z.object({
    op: z.literal("insert"),
    table: z.enum(INSERT_TABLES),
    rows: z.array(Values).min(1).max(MAX_ROWS),
  }),
  z.object({
    op: z.literal("update"),
    table: z.enum(UPDATE_TABLES),
    id: z.uuid(),
    values: Values.refine((v) => Object.keys(v).length > 0, "Aucune valeur à mettre à jour"),
  }),
]);


function forbiddenColumn(table: string, op: "insert" | "update", rows: Record<string, unknown>[]): string | null {
  const forbidden = [
    ...ALWAYS_FORBIDDEN,
    ...(FORBIDDEN_BY_TABLE[table] ?? []),
    ...(op === "update" ? (FORBIDDEN_ON_UPDATE[table] ?? []) : []),
  ];
  for (const row of rows) {
    const hit = Object.keys(row).find(
      (key) => forbidden.includes(key) && !(op === "insert" && key === "status" && row.status === INITIAL_STATUS[table]),
    );
    if (hit) return hit;
  }
  return null;
}

function dbError(error: { message: string; code?: string }) {
  // 23xxx : contrainte (check, unique, clé étrangère, non nul) -> erreur de la routine, pas du serveur.
  const status = error.code === "23505" ? 409 : error.code?.startsWith("23") || error.code === "PGRST204" ? 400 : 500;
  return NextResponse.json({ ok: false, error: error.message, code: error.code ?? null }, { status });
}

export async function POST(request: NextRequest) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.INGEST_SECRET)) {
    return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "Corps trop volumineux (256 Ko max)" }, { status: 413 });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "Corps JSON attendu" }, { status: 400 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
    return NextResponse.json({ ok: false, error: `${issue?.message ?? "Demande invalide"}${where}` }, { status: 400 });
  }
  const body = parsed.data;

  if (body.op !== "select") {
    const hit = forbiddenColumn(body.table, body.op, body.op === "insert" ? body.rows : [body.values]);
    if (hit) {
      return NextResponse.json({ ok: false, error: `Colonne non modifiable par un agent : ${body.table}.${hit}` }, { status: 400 });
    }
  }

  const admin = createAdminClient();
  // Sans session, owner_id() renvoie le propriétaire enregistré dans private.owner.
  const { data: ownerId, error: ownerError } = await admin.rpc("owner_id");
  if (ownerError || !ownerId) {
    return NextResponse.json({ ok: false, error: "Aucun propriétaire enregistré" }, { status: 503 });
  }

  // Tables et colonnes dynamiques (validées ci-dessus) : client non typé.
  const db = admin as unknown as SupabaseClient;

  if (body.op === "select") {
    let query = db.from(body.table).select("*").eq("owner_id", ownerId);
    for (const f of body.filters) {
      query = query.filter(f.column, f.op, f.value);
    }
    if (body.order) query = query.order(body.order.column, { ascending: body.order.ascending });
    const { data, error } = await query.limit(body.limit);
    if (error) return dbError(error);
    return NextResponse.json({ ok: true, table: body.table, op: "select", rows: data ?? [] });
  }

  if (body.op === "insert") {
    const rows = body.rows.map((row) => ({ ...row, owner_id: ownerId }));
    const query = DEDUP_ON_URL.has(body.table)
      ? db.from(body.table).upsert(rows, { onConflict: "url", ignoreDuplicates: true, defaultToNull: false })
      : db.from(body.table).insert(rows, { defaultToNull: false });
    const { data, error } = await query.select("*");
    if (error) return dbError(error);
    return NextResponse.json({ ok: true, table: body.table, op: "insert", rows: data ?? [], ignored: rows.length - (data?.length ?? 0) });
  }

  let update = db.from(body.table).update(body.values).eq("id", body.id).eq("owner_id", ownerId);
  const editableStatus = EDITABLE_ONLY_WHEN[body.table];
  if (editableStatus) update = update.eq("status", editableStatus);
  const { data, error } = await update.select("*");
  if (error) return dbError(error);
  if (!data || data.length === 0) {
    const hint = editableStatus ? ` (ou déjà traitée : seules les lignes « ${editableStatus} » sont modifiables)` : "";
    return NextResponse.json({ ok: false, error: `Ligne introuvable${hint}` }, { status: 404 });
  }
  return NextResponse.json({ ok: true, table: body.table, op: "update", rows: data });
}
