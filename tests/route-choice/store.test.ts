import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  consent: "granted" as string,
  inserts: [] as Array<{ table: string; row: unknown }>,
  deletes: [] as Array<{ table: string; id: string }>,
  error: null as null | { code: string; message: string },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { learning_consent: db.consent }, error: null }) }) }),
      insert: async (row: unknown) => {
        if (!db.error) db.inserts.push({ table, row });
        return { error: db.error };
      },
      delete: () => ({ eq: async (_c: string, id: string) => (db.deletes.push({ table, id }), { error: db.error }) }),
    }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ delete: () => ({ eq: async () => ({ error: null }), or: async () => ({ error: null }) }), update: () => ({ eq: async () => ({ error: null }) }) }),
  }),
}));

import { DELETE } from "@/app/api/forget-everything/route";
import { chooseRoute, type ChoiceLog, type RouteCandidate } from "@/lib/route-choice";
import { choiceRow, storeChoice } from "@/lib/route-choice/store";

import { buildPairs } from "@/lib/route-choice/bench/pairs";

const env = { ROUTE_CHOICE_LOG_DB: "1", NEXT_PUBLIC_SUPABASE_URL: "http://db.invalid", SUPABASE_SERVICE_ROLE_KEY: "test" };
const withIds = (label: "A" | "B", side: ReturnType<typeof buildPairs>[number]["a"]): RouteCandidate<unknown> => ({
  label,
  features: side.features,
  names: side.names,
  payload: { origin: { lat: 32.0853, lng: 34.7818 }, stops: side.features.stops.map((s, i) => ({ id: s.id, name: side.names[i], placeId: `place-${side.names[i]}`, coordinates: { lat: 32.1, lng: 34.8 } })) },
});
const log: ChoiceLog = { n: 2, generated: { B: "ok" }, survivors: ["A", "B"], dropped: [], permutation: [1, 0], judge: "haiku", judgeWinner: "B", judgeConfidence: 0.7, judgeViolations: { A: ["R3"] }, winner: "B", handPick: "A", fallbackUsed: "none", costMicros: { judge: 5 }, ms: { generate: 1, judge: 2 } };
const rowFor = (a: RouteCandidate<unknown>, b: RouteCandidate<unknown>) => choiceRow({ userId: "u1", rulesVersion: "v", shadow: true, costMicros: 12, log, candidates: [a, b] });

beforeEach(() => {
  Object.assign(db, { consent: "granted", error: null });
  db.inserts.length = 0;
  db.deletes.length = 0;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

describe("route_choice_events row", () => {
  it("holds no names, coordinates or free text, over every benchmark walk", () => {
    for (const p of buildPairs()) {
      const text = JSON.stringify(rowFor(withIds("A", p.a), withIds("B", p.b)));
      for (const name of [...p.a.names, ...p.b.names]) expect(text).not.toContain(name);
      expect(text).not.toMatch(/"(lat|lng|coordinates|origin|name|names|reason_text|why|request)"/);
      expect(text).not.toMatch(/\d{2}\.\d{4,}|place-/);
    }
  });
  it("records the walks, the judge and what was shown; a lodging stop gets no place key", () => {
    const p = buildPairs().find((x) => x.id === "C22-R9-end30")!;
    const row = rowFor(withIds("A", p.a), withIds("B", p.b));
    expect(row).toMatchObject({ user_id: "u1", shadow: true, judge_model: "haiku", judge_winner: "B", judge_confidence: 0.7, hand_pick: "A", shown: "A", cost_micros: 12, perm: "1,0" });
    const stops = row.candidates[1].stops;
    expect(stops[0].poi_key).toMatch(/^[0-9a-f]{64}$/);
    expect(stops.find((s) => s.kind === "lodging")).not.toHaveProperty("poi_key");
  });
  it("the judge answer reaches the log: pick, confidence and rule ids only", async () => {
    const [p] = buildPairs();
    const judge = { name: "f", pick: async (i: { candidates: Array<{ label: string; totalMin: number; repeatedKm: number }> }) => ({ label: i.candidates.find((c) => c.repeatedKm === 0.3)!.label, probabilities: {}, costMicros: 1, confidence: 0.6, violations: { X: ["R1", "go to the hotel"], Y: [] }, reason: "secret" }) };
    const b = { ...withIds("B", { ...p.b, features: { ...p.b.features, rules: [], stops: p.b.features.stops.map((s) => ({ ...s, id: `${s.id}b` })) } }) };
    const r = await chooseRoute({ a: withIds("A", p.a), requiredIds: [], judge, makeB: async () => ({ candidate: b }) });
    expect(r.log.judgeWinner).toBe("B");
    expect(r.log.judgeConfidence).toBe(0.6);
    expect(Object.values(r.log.judgeViolations!).flat().every((v) => v === "R1")).toBe(true);
    expect(JSON.stringify(r.log)).not.toMatch(/secret|hotel/);
  });
});

describe("storeChoice", () => {
  const row = () => rowFor(withIds("A", buildPairs()[0].a), withIds("B", buildPairs()[0].b));
  it("inserts only with the flag and the walker's consent", async () => {
    await storeChoice(row(), {});
    expect(db.inserts).toHaveLength(0);
    db.consent = "declined";
    await storeChoice(row(), env);
    expect(db.inserts).toHaveLength(0);
    db.consent = "granted";
    await storeChoice(row(), env);
    expect(db.inserts.map((i) => i.table)).toEqual(["route_choice_events"]);
  });
  it("a missing table falls back to the console and never throws", async () => {
    db.error = { code: "PGRST205", message: "no table" };
    await expect(storeChoice(row(), env)).resolves.toBeUndefined();
    expect(vi.mocked(console.info).mock.calls.some((c) => String(c[0]).includes("[route-choice] not stored"))).toBe(true);
  });
});

describe("forget everything", () => {
  it("deletes the walker's rows with the service role, and tolerates a missing table", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", env.NEXT_PUBLIC_SUPABASE_URL);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
    expect((await DELETE()).status).toBe(204);
    expect(db.deletes).toEqual([{ table: "route_choice_events", id: "u1" }, { table: "route_taste_weights", id: "u1" }]);
    db.error = { code: "PGRST205", message: "no table" };
    expect((await DELETE()).status).toBe(204);
    db.error = { code: "XX000", message: "down" };
    expect((await DELETE()).status).toBe(500);
    vi.unstubAllEnvs();
  });
});

describe("migration", () => {
  it("is service-role only", () => {
    const sql = readFileSync("supabase/migrations/20261207100000_route_choice_events.sql", "utf8");
    expect(sql).toContain("enable row level security");
    expect(sql).toMatch(/revoke all on table public\.route_choice_events from .*anon.*authenticated/);
    expect(sql).not.toContain("create policy");
    expect(sql).toContain("on delete cascade");
  });
});
