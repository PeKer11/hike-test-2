import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { SERVICE_ROLE_TABLES } from "@/app/api/forget-everything/route";
import { eventPairs, LEARNED_AFTER, newPosterior, topLearned, updatePosterior } from "@/lib/route-choice/personal";
import { FEATURE_NAMES } from "@/lib/route-choice/ranker-features";
import { GLOBAL_WEIGHTS } from "@/lib/route-choice/ranker";
import { choiceRow } from "@/lib/route-choice/store";
import { forgetTaste, loadPosterior, savePosterior } from "@/lib/route-choice/taste-store";

import { feat, stop } from "../aligner/helpers";

const parks = (n: number) => feat(Array.from({ length: n }, (_, i) => stop(`p${i}`, "park")), { km: 2 });
const museums = (n: number) => feat(Array.from({ length: n }, (_, i) => stop(`m${i}`, "museum")), { km: 2 });
const idx = (name: string) => FEATURE_NAMES.indexOf(name);

describe("event mappers", () => {
  it("map each signal to a pair with its weight", () => {
    const [shown, other] = [parks(2), museums(2)];
    expect(eventPairs({ kind: "other_option", shown, other })).toEqual([{ winner: other, loser: shown, weight: 1 }]);
    expect(eventPairs({ kind: "thumb", up: false, walk: shown, runnerUp: other })).toEqual([{ winner: other, loser: shown, weight: 1 }]);
    expect(eventPairs({ kind: "thumb", up: true, walk: shown, runnerUp: other })).toEqual([{ winner: shown, loser: other, weight: 1 }]);
    expect(eventPairs({ kind: "comfort_revert", original: shown, comfort: other })).toEqual([{ winner: shown, loser: other, weight: 1 }]);
    expect(eventPairs({ kind: "edit", shown, edited: other })).toEqual([{ winner: other, loser: shown, weight: 0.7 }]);
    expect(eventPairs({ kind: "finished", walk: shown, runnerUp: other })).toEqual([{ winner: shown, loser: other, weight: 0.3 }]);
    expect(eventPairs({ kind: "dropped", walk: shown, runnerUp: other })).toEqual([{ winner: other, loser: shown, weight: 0.3 }]);
    expect(eventPairs({ kind: "thumb", up: true, walk: shown })).toEqual([]);
  });
});

describe("posterior", () => {
  it("moves toward consistent evidence, narrows the spread, and stays small after one event", () => {
    let p = newPosterior(GLOBAL_WEIGHTS.length);
    expect(p.mean.every((m) => m === 0)).toBe(true);
    const pair = { winner: museums(2), loser: parks(2), weight: 1 };
    const one = updatePosterior(p, pair, GLOBAL_WEIGHTS);
    expect(one.n).toBe(1);
    expect(one.mean[idx("share_museum")]).toBeGreaterThan(0);
    expect(one.mean[idx("share_park")]).toBeLessThan(0);
    expect(Math.abs(one.mean[idx("share_museum")])).toBeLessThan(0.5);
    expect(one.var[idx("share_museum")]).toBeLessThan(p.var[idx("share_museum")]);
    expect(one.var[idx("km")]).toBe(p.var[idx("km")]);
    for (let i = 0; i < 10; i += 1) p = updatePosterior(p, pair, GLOBAL_WEIGHTS);
    expect(p.mean[idx("share_museum")]).toBeGreaterThan(one.mean[idx("share_museum")]);
  });

  it("learned preferences show only after enough events, strongest first, in plain words", () => {
    let p = newPosterior(GLOBAL_WEIGHTS.length);
    const pair = { winner: museums(2), loser: parks(2), weight: 1 };
    for (let i = 0; i < LEARNED_AFTER - 1; i += 1) p = updatePosterior(p, pair, GLOBAL_WEIGHTS);
    expect(topLearned(p)).toEqual([]);
    p = updatePosterior(p, pair, GLOBAL_WEIGHTS);
    const top = topLearned(p);
    expect(top.length).toBeGreaterThan(0);
    expect(top.length).toBeLessThanOrEqual(3);
    expect(top.map((t) => t.text).join(" ")).toMatch(/museum/);
  });
});

/** A fake service-role client: records calls, answers consent from `granted`. */
function fakeDb(granted: boolean, row: unknown = null) {
  const calls: Array<[string, string, unknown?]> = [];
  const q = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: table === "profiles" ? { learning_consent: granted ? "granted" : "declined" } : row, error: null });
    chain.upsert = async (v: unknown) => (calls.push([table, "upsert", v]), { error: null });
    chain.delete = () => ({ eq: async () => (calls.push([table, "delete"]), { error: null }) });
    return chain;
  };
  return { calls, from: vi.fn(q) };
}

describe("taste store", () => {
  it("reads and writes only with learning consent; forget deletes", async () => {
    const p = newPosterior(GLOBAL_WEIGHTS.length);
    const no = fakeDb(false, { model_version: "v1", mean: p.mean, var: p.var, n: 3 });
    expect(await loadPosterior("u", no as never)).toBeNull();
    await savePosterior("u", p, no as never);
    expect(no.calls).toEqual([]);

    const yes = fakeDb(true, { model_version: "v1", mean: p.mean, var: p.var, n: 3 });
    expect((await loadPosterior("u", yes as never))?.n).toBe(3);
    await savePosterior("u", p, yes as never);
    expect(yes.calls[0][0]).toBe("route_taste_weights");
    expect(Object.keys(yes.calls[0][2] as object).sort()).toEqual(["mean", "model_version", "n", "updated_at", "user_id", "var"]);
    expect(await forgetTaste("u", yes as never)).toBe(true);
    expect(yes.calls.at(-1)).toEqual(["route_taste_weights", "delete"]);
  });

  it("weights of another model version are ignored", async () => {
    const db = fakeDb(true, { model_version: "v0", mean: [1], var: [1], n: 3 });
    expect(await loadPosterior("u", db as never)).toBeNull();
  });
});

describe("privacy and forget everything", () => {
  it("both learning tables are deleted by Forget everything", () => {
    expect(SERVICE_ROLE_TABLES).toEqual(expect.arrayContaining(["route_choice_events", "route_taste_weights"]));
  });

  it("the migration: own-row read/delete, server-only writes, cascade, the new event columns", () => {
    const sql = readFileSync("supabase/migrations/20261208100000_route_taste.sql", "utf8");
    expect(sql).toMatch(/create table if not exists public\.route_taste_weights/);
    expect(sql).toMatch(/references auth\.users \(id\) on delete cascade/);
    expect(sql).toMatch(/for select[\s\S]*auth\.uid\(\) = user_id/);
    expect(sql).toMatch(/for delete[\s\S]*auth\.uid\(\) = user_id/);
    expect(sql).not.toMatch(/for (insert|update|all)/);
    for (const col of ["ranker_pick text", "ranker_scores jsonb", "propensity real", "outcome text"]) expect(sql).toContain(`add column if not exists ${col}`);
  });

  it("an event row carries the ranker's numbers only when it ran, never names or coordinates", () => {
    const base = { userId: "u", rulesVersion: "r", shadow: true, costMicros: 0, candidates: [] };
    const log = { n: 2, generated: {}, survivors: ["A", "B"], dropped: [], winner: "A", handPick: "A", fallbackUsed: "no_judge", costMicros: { judge: 0 }, ms: { generate: 0, judge: 0 } } as const;
    expect(choiceRow({ ...base, log: { ...log } } as never)).not.toHaveProperty("ranker_pick");
    const row = choiceRow({ ...base, log: { ...log, rankerPick: "B", rankerScores: [0.1, 0.4], propensity: [0.2, 0.8] } } as never);
    expect(row).toMatchObject({ ranker_pick: "B", ranker_scores: [0.1, 0.4], propensity: 0.8 });
  });
});
