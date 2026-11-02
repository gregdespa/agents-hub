import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, FireRequestRow } from "@hapaxio/shared/database";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_FIRES_PER_HOUR, monthStartParis, requestFire, sendFireRequest } from "./fire";

// ---------------------------------------------------------------------------
// Client Supabase simulé : une base en mémoire qui comprend le sous-ensemble du
// query builder utilisé par lib/fire (select/insert/update, eq/in/gte/not, order, limit,
// single/maybeSingle, comptage en mode head).
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null; count: number | null };

class FakeQuery implements PromiseLike<Result> {
  private op: "select" | "insert" | "update" = "select";
  private payload: Row = {};
  private filters: ((row: Row) => boolean)[] = [];
  private sort?: { column: string; ascending: boolean };
  private max?: number;
  private head = false;

  constructor(
    private readonly db: FakeDb,
    private readonly table: string,
  ) {}

  select(_columns?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.head) this.head = true;
    return this;
  }
  insert(values: Row) {
    this.op = "insert";
    this.payload = values;
    return this;
  }
  update(values: Row) {
    this.op = "update";
    this.payload = values;
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  gte(column: string, value: string) {
    // Horodatages ISO (toISOString) : l'ordre lexicographique est l'ordre chronologique.
    this.filters.push((row) => typeof row[column] === "string" && (row[column] as string) >= value);
    return this;
  }
  not(column: string) {
    this.filters.push((row) => row[column] !== null && row[column] !== undefined);
    return this;
  }
  order(column: string, opts: { ascending?: boolean } = {}) {
    this.sort = { column, ascending: opts.ascending ?? true };
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }

  async single(): Promise<Result> {
    const rows = this.run();
    return rows[0]
      ? { data: rows[0], error: null, count: null }
      : { data: null, error: { message: "Aucune ligne" }, count: null };
  }
  async maybeSingle(): Promise<Result> {
    return { data: this.run()[0] ?? null, error: null, count: null };
  }
  then<A = Result, B = never>(
    onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    const rows = this.run();
    const result: Result = { data: this.head ? null : rows, error: null, count: rows.length };
    return Promise.resolve(result).then(onFulfilled, onRejected);
  }

  private run(): Row[] {
    const rows = (this.db.tables[this.table] ??= []);
    if (this.op === "insert") {
      const row = { ...this.db.defaults(this.table), ...this.payload };
      rows.push(row);
      return [structuredClone(row)];
    }
    let matched = rows.filter((row) => this.filters.every((f) => f(row)));
    if (this.op === "update") {
      for (const row of matched) Object.assign(row, this.payload);
      return matched.map((row) => structuredClone(row));
    }
    if (this.sort) {
      const { column, ascending } = this.sort;
      matched = [...matched].sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
    }
    if (this.max !== undefined) matched = matched.slice(0, this.max);
    return matched.map((row) => structuredClone(row));
  }
}

const RUN_DEFAULTS = {
  kind: "manual",
  scheduled_for: null,
  model: null,
  finished_at: null,
  turns: null,
  input_tokens: null,
  output_tokens: null,
  cache_read_tokens: null,
  cache_write_tokens: null,
  web_searches: null,
  cost_usd: null,
  result_text: null,
} as const;

class FakeDb {
  tables: Record<string, Row[]> = {};

  from(table: string) {
    return new FakeQuery(this, table);
  }

  defaults(table: string): Row {
    const now = new Date().toISOString();
    const base = { id: randomUUID(), owner_id: "owner", created_at: now };
    if (table !== "fire_requests") return base;
    return {
      ...base,
      status: "pending",
      attempts: 0,
      next_attempt_at: now,
      sent_at: null,
      last_error: null,
      ...RUN_DEFAULTS,
    };
  }

  get fireRequests() {
    return (this.tables.fire_requests ?? []) as unknown as FireRequestRow[];
  }

  asClient() {
    return this as unknown as SupabaseClient<Database>;
  }
}

function fireRequest(overrides: Partial<FireRequestRow>): FireRequestRow {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    owner_id: "owner",
    created_at: now,
    agent_slug: "jarvis",
    text: "demande",
    status: "pending",
    attempts: 0,
    next_attempt_at: now,
    sent_at: null,
    last_error: null,
    ...RUN_DEFAULTS,
    ...overrides,
  };
}

const minutesFromNow = (iso: string) => (Date.parse(iso) - Date.now()) / 60_000;

// ---------------------------------------------------------------------------

let db: FakeDb;
let fetchMock: ReturnType<typeof vi.fn>;

function respondWith(status: number, body: unknown) {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  db = new FakeDb();
  db.tables.agents = [
    { slug: "jarvis", enabled: true, model: "claude-sonnet-5-5" },
    { slug: "nutrition", enabled: true, model: "claude-haiku-5-5" },
    { slug: "sport", enabled: false, model: "claude-haiku-5-5" },
  ];
  db.tables.settings = [{ key: "llm_budget", value: { monthly_usd: 5 } }];
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test");
  vi.stubEnv("AGENT_DATABASE_URL", "postgresql://hapaxio_agent:x@db.test:6543/postgres");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://hapaxio.test/");
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("requestFire", () => {
  it("refuse un slug inconnu sans rien écrire", async () => {
    const outcome = await requestFire(db.asClient(), "inconnu", "x");
    expect(outcome).toEqual({ status: "refused", reason: "Agent inconnu" });
    expect(db.fireRequests).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuse un agent désactivé sans rien écrire ni lancer l'agent", async () => {
    const outcome = await requestFire(db.asClient(), "sport", "Séance enregistrée");
    expect(outcome).toEqual({ status: "refused", reason: "Agent désactivé" });
    expect(db.fireRequests).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("regroupe une demande rapprochée avec la précédente (coalesce)", async () => {
    const previous = fireRequest({
      agent_slug: "nutrition",
      status: "sent",
      created_at: new Date(Date.now() - 20_000).toISOString(),
    });
    db.tables.fire_requests = [previous as unknown as Row];

    const outcome = await requestFire(db.asClient(), "nutrition", "Nouvelle photo", { coalesceSeconds: 60 });

    expect(outcome.status).toBe("coalesced");
    expect(outcome.status === "coalesced" && outcome.request.id).toBe(previous.id);
    expect(db.fireRequests).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ne regroupe pas avec une demande plus ancienne que la fenêtre", async () => {
    db.tables.fire_requests = [
      fireRequest({ agent_slug: "nutrition", status: "sent", created_at: new Date(Date.now() - 120_000).toISOString() }),
    ] as unknown as Row[];
    respondWith(202, { ok: true });

    const outcome = await requestFire(db.asClient(), "nutrition", "Nouvelle photo", { coalesceSeconds: 60 });

    expect(outcome.status).toBe("sent");
    expect(db.fireRequests).toHaveLength(2);
  });

  it("met la demande en attente une heure quand la limite horaire est atteinte", async () => {
    const sentAt = new Date(Date.now() - 10 * 60_000).toISOString();
    db.tables.fire_requests = Array.from({ length: MAX_FIRES_PER_HOUR }, () =>
      fireRequest({ status: "sent", sent_at: sentAt, created_at: sentAt }),
    ) as unknown as Row[];

    const outcome = await requestFire(db.asClient(), "jarvis", "Demande");

    expect(outcome.status).toBe("pending");
    if (outcome.status !== "pending") throw new Error("attendu : pending");
    expect(outcome.request.status).toBe("pending");
    expect(outcome.request.attempts).toBe(0);
    expect(outcome.request.last_error).toBe("Limite horaire atteinte");
    expect(minutesFromNow(outcome.request.next_attempt_at)).toBeGreaterThan(59);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lance l'exécution par /api/run et note le modèle de l'agent", async () => {
    respondWith(202, { ok: true });

    const outcome = await requestFire(db.asClient(), "jarvis", "Bloque 2 h demain matin");

    expect(outcome.status).toBe("sent");
    if (outcome.status !== "sent") throw new Error("attendu : sent");
    expect(outcome.request).toMatchObject({
      status: "sent",
      attempts: 1,
      model: "claude-sonnet-5-5",
      last_error: null,
      text: "Bloque 2 h demain matin",
    });
    expect(outcome.request.sent_at).not.toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://hapaxio.test/api/run");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer cron-secret");
    expect(JSON.parse(init.body as string)).toEqual({ id: outcome.request.id });
  });

  it("considère un 409 comme lancé (exécution déjà en cours)", async () => {
    respondWith(409, { error: "déjà en cours" });
    const outcome = await requestFire(db.asClient(), "jarvis", "Demande");
    expect(outcome.status).toBe("sent");
  });

  it("garde la demande en attente avec réessai dans 5 min si le lancement échoue", async () => {
    respondWith(503, { error: "unavailable" });

    const outcome = await requestFire(db.asClient(), "jarvis", "Demande");

    expect(outcome.status).toBe("pending");
    if (outcome.status !== "pending") throw new Error("attendu : pending");
    expect(outcome.reason).toBe("Réessai dans 5 min");
    expect(outcome.request.status).toBe("pending");
    expect(outcome.request.attempts).toBe(1);
    expect(outcome.request.last_error).toMatch(/HTTP 503/);
    const delay = minutesFromNow(outcome.request.next_attempt_at);
    expect(delay).toBeGreaterThan(4.9);
    expect(delay).toBeLessThan(5.1);
  });

  it("refuse de lancer quand le budget du mois est atteint, sans appel réseau", async () => {
    db.tables.fire_requests = [
      fireRequest({ status: "done", cost_usd: 3.2 }),
      fireRequest({ status: "done", cost_usd: 1.9 }),
    ] as unknown as Row[];

    const outcome = await requestFire(db.asClient(), "jarvis", "Demande");

    expect(outcome.status).toBe("failed");
    if (outcome.status !== "failed") throw new Error("attendu : failed");
    expect(outcome.reason).toMatch(/^Budget mensuel atteint \(5,10 \$ sur 5,00 \$\)/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("échoue sans appel réseau quand la clé API manque", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");

    const outcome = await requestFire(db.asClient(), "jarvis", "Demande");

    expect(outcome.status).toBe("failed");
    if (outcome.status !== "failed") throw new Error("attendu : failed");
    expect(outcome.reason).toContain("ANTHROPIC_API_KEY");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("sendFireRequest (rejeu par le cron)", () => {
  it("abandonne après le dernier essai même si l'erreur est rejouable", async () => {
    const request = fireRequest({ attempts: 4 });
    db.tables.fire_requests = [request as unknown as Row];
    respondWith(503, { error: "unavailable" });

    const outcome = await sendFireRequest(db.asClient(), request);

    expect(outcome.status).toBe("failed");
    expect(db.fireRequests[0]).toMatchObject({ status: "failed", attempts: 5 });
  });

  it("espace les réessais (5, 15, 60 min…)", async () => {
    const request = fireRequest({ attempts: 1 });
    db.tables.fire_requests = [request as unknown as Row];
    respondWith(500, "erreur");

    const outcome = await sendFireRequest(db.asClient(), request);

    expect(outcome.status).toBe("pending");
    expect(db.fireRequests[0].attempts).toBe(2);
    expect(minutesFromNow(db.fireRequests[0].next_attempt_at)).toBeGreaterThan(14.9);
  });
});

describe("monthStartParis", () => {
  it("minuit le 1er du mois à Paris, en heure d'hiver et d'été", () => {
    expect(monthStartParis(new Date("2026-11-02T10:00:00Z"))).toBe("2026-10-31T23:00:00.000Z");
    expect(monthStartParis(new Date("2026-07-15T10:00:00Z"))).toBe("2026-06-30T22:00:00.000Z");
    // 31 octobre 23:30 UTC = 1er novembre 00:30 à Paris.
    expect(monthStartParis(new Date("2026-10-31T23:30:00Z"))).toBe("2026-10-31T23:00:00.000Z");
  });
});
