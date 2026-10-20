import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@hapaxio/shared/database";
import { buildIcs, decideApproval, payloadsEqual, readCalendarBlock, refHref } from "./approvals";

// Client Supabase simulé : tables en mémoire, filtres eq/in/neq/ilike, select/insert/update, single/maybeSingle.
type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

function fakeSupabase(tables: Tables, failOn: { table: string; op: "insert" | "update" }[] = []) {
  let seq = 0;
  function from(table: string) {
    const rows = (tables[table] ??= []);
    let op: "select" | "insert" | "update" = "select";
    let payload: Row | null = null;
    const filters: ((r: Row) => boolean)[] = [];
    let returning = false;

    const run = () => {
      if (failOn.some((f) => f.table === table && f.op === op)) {
        return { data: null, error: { message: `échec ${op} ${table}` } };
      }
      if (op === "insert") {
        const row = { id: `gen-${++seq}`, created_at: new Date().toISOString(), ...payload };
        rows.push(row);
        return { data: [row], error: null };
      }
      const matched = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") for (const r of matched) Object.assign(r, payload);
      return { data: op === "update" && !returning ? null : matched.map((r) => ({ ...r })), error: null };
    };

    const builder = {
      select() {
        returning = op !== "select";
        return builder;
      },
      insert(values: Row) {
        op = "insert";
        payload = values;
        return builder;
      },
      update(values: Row) {
        op = "update";
        payload = values;
        return builder;
      },
      eq(col: string, value: unknown) {
        filters.push((r) => r[col] === value);
        return builder;
      },
      in(col: string, values: unknown[]) {
        filters.push((r) => values.includes(r[col]));
        return builder;
      },
      neq(col: string, value: unknown) {
        filters.push((r) => r[col] !== value);
        return builder;
      },
      ilike(col: string, pattern: string) {
        const needle = pattern.replace(/^%|%$/g, "").toLowerCase();
        filters.push((r) => String(r[col] ?? "").toLowerCase().includes(needle));
        return builder;
      },
      limit() {
        return builder;
      },
      maybeSingle() {
        const { data, error } = run();
        return Promise.resolve({ data: Array.isArray(data) ? (data[0] ?? null) : data, error });
      },
      single() {
        const { data, error } = run();
        const row = Array.isArray(data) ? data[0] : null;
        return Promise.resolve(row ? { data: row, error } : { data: null, error: error ?? { message: "no row" } });
      },
      then<T>(resolve: (v: { data: unknown; error: unknown }) => T, reject?: (e: unknown) => T) {
        return Promise.resolve(run()).then(resolve, reject);
      },
    };
    return builder;
  }
  return { from } as unknown as SupabaseClient<Database>;
}

const NOW = new Date("2026-10-20T10:00:00.000Z");
const IN_5_DAYS = "2026-10-25T10:00:00.000Z";

function approval(overrides: Row): Row {
  return {
    id: "a1",
    owner_id: "u1",
    created_at: "2026-10-19T08:00:00.000Z",
    agent_slug: "leads",
    kind: "email_draft",
    title: "Mail à la Péniche",
    payload: { to: "contact@peniche.fr", subject: "Bonjour", body: "Texte" },
    status: "pending",
    decided_at: null,
    decision_note: null,
    ref_table: null,
    ref_id: null,
    ...overrides,
  };
}

describe("decideApproval", () => {
  let tables: Tables;

  beforeEach(() => {
    tables = {
      approvals: [],
      leads: [{ id: "l1", project: "shakeup", status: "new", company: "La Péniche", next_action_at: null }],
      job_offers: [{ id: "j1", status: "new" }],
      social_posts: [{ id: "p1", status: "draft", draft_md: "Ancien texte" }],
      tasks: [],
    };
  });

  it("refuse une validation introuvable", async () => {
    const res = await decideApproval(fakeSupabase(tables), "absent", { decision: "approved" });
    expect(res).toMatchObject({ ok: false, code: "not_found" });
  });

  it("refuse une validation déjà traitée", async () => {
    tables.approvals.push(approval({ status: "approved" }));
    const res = await decideApproval(fakeSupabase(tables), "a1", { decision: "rejected" });
    expect(res).toMatchObject({ ok: false, code: "already_decided" });
  });

  it("mail lié à un lead : contacté, relance à J+5 et tâche créée", async () => {
    tables.approvals.push(approval({ ref_table: "leads", ref_id: "l1" }));
    const res = await decideApproval(fakeSupabase(tables), "a1", { decision: "approved", now: NOW });

    expect(res).toMatchObject({ ok: true, status: "approved", warnings: [] });
    expect(tables.approvals[0]).toMatchObject({ status: "approved", decided_at: NOW.toISOString(), decision_note: null });
    expect(tables.leads[0]).toMatchObject({ status: "contacted", next_action_at: IN_5_DAYS });
    expect(tables.tasks).toHaveLength(1);
    expect(tables.tasks[0]).toMatchObject({
      title: "Relancer La Péniche",
      source: "inbox",
      project: "shakeup",
      due_at: IN_5_DAYS,
    });
    expect(tables.tasks[0]).not.toHaveProperty("owner_id");
    expect(tables.tasks[0].notes).toContain("[lead:l1]");
  });

  it("relance déjà créée par l'agent leads : recalée à J+5, pas de doublon", async () => {
    tables.tasks.push({ id: "t1", title: "Relancer La Péniche", status: "todo", notes: "[lead:l1]", due_at: null });
    tables.approvals.push(approval({ ref_table: "leads", ref_id: "l1" }));
    await decideApproval(fakeSupabase(tables), "a1", { decision: "approved", now: NOW });
    expect(tables.tasks).toHaveLength(1);
    expect(tables.tasks[0]).toMatchObject({ id: "t1", due_at: IN_5_DAYS });
  });

  it("ne change pas le statut d'un lead déjà plus avancé", async () => {
    tables.leads[0].status = "replied";
    tables.approvals.push(approval({ ref_table: "leads", ref_id: "l1" }));
    await decideApproval(fakeSupabase(tables), "a1", { decision: "approved", now: NOW });
    expect(tables.leads[0]).toMatchObject({ status: "replied", next_action_at: IN_5_DAYS });
  });

  it("payload modifié : statut edited et payload enregistré", async () => {
    tables.approvals.push(approval({ ref_table: "leads", ref_id: "l1" }));
    const edited = { to: "contact@peniche.fr", subject: "Bonjour", body: "Texte corrigé" };
    const res = await decideApproval(fakeSupabase(tables), "a1", {
      decision: "approved",
      editedPayload: edited,
      note: "  envoyé depuis Gmail ",
      now: NOW,
    });
    expect(res).toMatchObject({ ok: true, status: "edited" });
    expect(tables.approvals[0]).toMatchObject({ status: "edited", payload: edited, decision_note: "envoyé depuis Gmail" });
  });

  it("payload identique (clés dans un autre ordre) : reste approved", async () => {
    tables.approvals.push(approval({}));
    const res = await decideApproval(fakeSupabase(tables), "a1", {
      decision: "approved",
      editedPayload: { body: "Texte", subject: "Bonjour", to: "contact@peniche.fr" },
    });
    expect(res).toMatchObject({ ok: true, status: "approved" });
  });

  it("rejet : aucun effet sur la ligne liée", async () => {
    tables.approvals.push(approval({ ref_table: "leads", ref_id: "l1" }));
    const res = await decideApproval(fakeSupabase(tables), "a1", {
      decision: "rejected",
      editedPayload: { body: "ignoré" },
      note: "Hors cible",
      now: NOW,
    });
    expect(res).toMatchObject({ ok: true, status: "rejected" });
    expect(tables.approvals[0]).toMatchObject({ status: "rejected", decision_note: "Hors cible" });
    expect((tables.approvals[0].payload as Row).body).toBe("Texte");
    expect(tables.leads[0]).toMatchObject({ status: "new", next_action_at: null });
    expect(tables.tasks).toHaveLength(0);
  });

  it("candidature liée à une offre : statut applied", async () => {
    tables.approvals.push(approval({ kind: "application", agent_slug: "stage", ref_table: "job_offers", ref_id: "j1" }));
    await decideApproval(fakeSupabase(tables), "a1", { decision: "approved" });
    expect(tables.job_offers[0].status).toBe("applied");
  });

  it("candidature : ne fait pas reculer une offre en entretien", async () => {
    tables.job_offers[0].status = "interview";
    tables.approvals.push(approval({ kind: "application", ref_table: "job_offers", ref_id: "j1" }));
    await decideApproval(fakeSupabase(tables), "a1", { decision: "approved" });
    expect(tables.job_offers[0].status).toBe("interview");
  });

  it("post approuvé tel quel : statut approved, texte inchangé", async () => {
    tables.approvals.push(
      approval({ kind: "post", payload: { platform: "linkedin", text: "Ancien texte" }, ref_table: "social_posts", ref_id: "p1" }),
    );
    await decideApproval(fakeSupabase(tables), "a1", { decision: "approved" });
    expect(tables.social_posts[0]).toMatchObject({ status: "approved", draft_md: "Ancien texte" });
  });

  it("post modifié : draft_md mis à jour", async () => {
    tables.approvals.push(
      approval({ kind: "post", payload: { platform: "linkedin", text: "Ancien texte" }, ref_table: "social_posts", ref_id: "p1" }),
    );
    await decideApproval(fakeSupabase(tables), "a1", {
      decision: "approved",
      editedPayload: { platform: "linkedin", text: "Nouveau texte" },
    });
    expect(tables.social_posts[0]).toMatchObject({ status: "approved", draft_md: "Nouveau texte" });
  });

  it("créneau : rien en base hormis la décision", async () => {
    tables.approvals.push(
      approval({ kind: "calendar_block", payload: { start: "2026-10-21T09:00:00+02:00", end: "2026-10-21T10:00:00+02:00", title: "Sport" } }),
    );
    const before = JSON.stringify({ ...tables, approvals: [] });
    const res = await decideApproval(fakeSupabase(tables), "a1", { decision: "approved" });
    expect(res).toMatchObject({ ok: true, status: "approved", warnings: [] });
    expect(JSON.stringify({ ...tables, approvals: [] })).toBe(before);
  });

  it("échec d'un effet : décision conservée, avertissement renvoyé", async () => {
    tables.approvals.push(approval({ ref_table: "leads", ref_id: "l1" }));
    const res = await decideApproval(fakeSupabase(tables, [{ table: "tasks", op: "insert" }]), "a1", {
      decision: "approved",
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.warnings[0]).toMatch(/Tâche de relance non enregistrée/);
    expect(tables.approvals[0].status).toBe("approved");
  });

  it("lead supprimé : avertissement sans erreur", async () => {
    tables.approvals.push(approval({ ref_table: "leads", ref_id: "disparu" }));
    const res = await decideApproval(fakeSupabase(tables), "a1", { decision: "approved" });
    expect(res).toMatchObject({ ok: true, warnings: ["Le lead lié n'existe plus."] });
  });
});

describe("utilitaires", () => {
  it("payloadsEqual ignore l'ordre des clés", () => {
    expect(payloadsEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(payloadsEqual({ a: 1 }, { a: 2 })).toBe(false);
  });

  it("refHref pointe vers la bonne page", () => {
    expect(refHref("leads", "x")).toBe("/leads?lead=x");
    expect(refHref("job_offers", "y")).toBe("/stage?offer=y");
    expect(refHref("social_posts", "z")).toBe("/social");
    expect(refHref(null, "z")).toBeNull();
  });

  it("buildIcs : dates ISO converties en UTC, texte échappé", () => {
    const ics = buildIcs(
      readCalendarBlock({ start: "2026-10-21T09:00:00+02:00", end: "2026-10-21T10:30:00+02:00", title: "Sport, haut du corps" }),
      { uid: "a1", fallbackDate: "2026-10-20", now: NOW },
    );
    expect(ics).toContain("DTSTART:20261021T070000Z\r\n");
    expect(ics).toContain("DTEND:20261021T083000Z\r\n");
    expect(ics).toContain("SUMMARY:Sport\\, haut du corps\r\n");
    expect(ics).toContain("DTSTAMP:20261020T100000Z");
  });

  it("buildIcs : heure seule interprétée à Paris le jour donné", () => {
    const ics = buildIcs({ start: "9:00", end: "10:30", title: "Lecture" }, { uid: "a1", fallbackDate: "2026-10-20" });
    expect(ics).toContain("DTSTART;TZID=Europe/Paris:20261020T090000");
    expect(ics).toContain("DTEND;TZID=Europe/Paris:20261020T103000");
  });

  it("buildIcs : null si les dates sont illisibles", () => {
    expect(buildIcs({ start: "demain", end: "", title: "x" }, { uid: "a1", fallbackDate: "2026-10-20" })).toBeNull();
  });
});
