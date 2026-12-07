import { describe, expect, it, vi } from "vitest";

import { learnFlag, learnFromEvent, rowEvent } from "@/lib/route-choice/learn";
import { FEATURE_NAMES, rankerFeatures } from "@/lib/route-choice/ranker-features";
import { choiceRow } from "@/lib/route-choice/store";

import { feat, stop } from "../aligner/helpers";
import { cand } from "./helpers";

const idx = (name: string) => FEATURE_NAMES.indexOf(name);
const parks = rankerFeatures(feat([stop("p1", "park"), stop("p2", "park")]));
const museums = rankerFeatures(feat([stop("m1", "museum"), stop("m2", "museum")]));
const row = (over: Record<string, unknown> = {}) => ({
  shown: "A",
  dropped: [{ label: "C", reason: "time" }],
  outcome: null,
  candidates: [
    { label: "A", x: parks },
    { label: "B", x: museums },
    { label: "C", x: museums },
  ],
  ...over,
});

/** A fake service-role client: consent from `granted`, the event row, and what was written. */
function fakeDb(granted: boolean, event: unknown) {
  const writes: Array<[string, string, unknown]> = [];
  const from = vi.fn((table: string) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: table === "profiles" ? { learning_consent: granted ? "granted" : "declined" } : table === "route_choice_events" ? event : null, error: null });
    chain.upsert = async (v: unknown) => (writes.push([table, "upsert", v]), { error: null });
    chain.update = (v: unknown) => (writes.push([table, "update", v]), { eq: () => ({ eq: async () => ({ error: null }) }) });
    return chain;
  });
  return { from, writes };
}

describe("learning events from what the walker did (§16.2 table)", () => {
  it("the flag is off by default", () => {
    expect(learnFlag({})).toBe(false);
    expect(learnFlag({ ROUTE_TASTE_LEARN: "1" })).toBe(true);
  });
  it("finished/dropped pair the shown walk with the best stored survivor; dropped walks are not counterparts", () => {
    expect(rowEvent(row(), "finished")).toEqual({ kind: "finished", walk: parks, runnerUp: museums });
    expect(rowEvent(row(), "dropped")).toEqual({ kind: "dropped", walk: parks, runnerUp: museums });
    expect(rowEvent(row({ candidates: [{ label: "A", x: parks }, { label: "C", x: museums }] }), "finished")).toBeNull();
  });
  it("a comfort revert needs the stored main-streets walk (Dcomfort)", () => {
    expect(rowEvent(row(), "comfort_revert")).toBeNull();
    const withComfort = row({ candidates: [{ label: "A", x: parks }, { label: "Dcomfort", x: museums }] });
    expect(rowEvent(withComfort, "comfort_revert")).toEqual({ kind: "comfort_revert", original: parks, comfort: museums });
  });
  it("rows from before the feature vectors were stored give nothing", () => {
    expect(rowEvent(row({ candidates: [{ label: "A" }, { label: "B" }] }), "finished")).toBeNull();
  });
  it("updates and saves the walker's offset with consent, and marks the row so the same signal counts once", async () => {
    const db = fakeDb(true, row());
    expect(await learnFromEvent("u1", "ref-1", "dropped", db as never)).toBe("learned");
    const saved = db.writes.find((w) => w[0] === "route_taste_weights")![2] as { mean: number[]; n: number };
    expect(saved.n).toBe(1);
    expect(saved.mean[idx("share_museum")]).toBeGreaterThan(0);
    expect(saved.mean[idx("share_park")]).toBeLessThan(0);
    expect(db.writes.find((w) => w[0] === "route_choice_events")![2]).toEqual({ outcome: "walker:dropped" });
    const again = fakeDb(true, row({ outcome: "walker:dropped" }));
    expect(await learnFromEvent("u1", "ref-1", "dropped", again as never)).toBe("already");
    expect(again.writes).toEqual([]);
  });
  it("nothing without consent, without the build, or without a counterpart", async () => {
    const no = fakeDb(false, row());
    expect(await learnFromEvent("u1", "ref-1", "finished", no as never)).toBe("no_consent");
    expect(no.writes).toEqual([]);
    expect(await learnFromEvent("u1", "ref-1", "finished", fakeDb(true, null) as never)).toBe("no_build");
    expect(await learnFromEvent("u1", "ref-1", "comfort_revert", fakeDb(true, row()) as never)).toBe("no_pair");
    expect(await learnFromEvent("u1", "ref-1", "finished", null)).toBe("no_consent");
  });
  it("the event row stores the build's id and each walk's feature numbers (no names, coordinates or Google values)", () => {
    const log = { n: 2, generated: {}, survivors: ["A", "B"], dropped: [], winner: "A", handPick: "A", fallbackUsed: "no_judge", costMicros: { judge: 0 }, ms: { generate: 0, judge: 0 } } as const;
    const r = choiceRow({ id: "ref-1", userId: "u", rulesVersion: "r", shadow: true, costMicros: 0, log, candidates: [cand("A", ["a"]), cand("B", ["b"])] } as never);
    expect(r.id).toBe("ref-1");
    expect(r.candidates[0].x).toHaveLength(FEATURE_NAMES.length);
    expect(r.candidates[0].x.every((v: number) => typeof v === "number")).toBe(true);
    expect(choiceRow({ userId: "u", rulesVersion: "r", shadow: true, costMicros: 0, log, candidates: [] } as never)).not.toHaveProperty("id");
  });
});
