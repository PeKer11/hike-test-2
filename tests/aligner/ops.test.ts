import { describe, expect, it } from "vitest";

import { detectDefects, variantC } from "@/lib/aligner";
import { applyOps, proposeOps, validateOps, type PoolPlace } from "@/lib/aligner/ops";

import { feat, stop } from "./helpers";

const pool: PoolPlace[] = [{ id: "p1", category: "food", rating: 4.5 }, { id: "p2", category: "park", excluded: true }, { id: "p3", category: "museum", vote: -1 }, { id: "p4", category: "museum", rating: 4 }];

describe("validateOps", () => {
  const f = feat([stop("a"), stop("b", "park", { pinned: true }), stop("c", "park", { asked: true }), stop("d", "park", { visited: true }), stop("e")]);
  const v = (ops: unknown[]) => validateOps(ops, { features: f, pool });
  it("rejects ops on pinned, asked and visited stops", () => {
    for (const index of [1, 2, 3]) expect(v([{ op: "remove_stop", index, reason: "x" }]).ops).toEqual([]);
    expect(v([{ op: "replace_stop", index: 1, with: { candidate_id: "p1" }, reason: "x" }]).rejected).toEqual(["protected_stop"]);
  });
  it("rejects unknown candidate ids, extra keys, bad indexes and more than 2 ops", () => {
    expect(v([{ op: "replace_stop", index: 0, with: { candidate_id: "nope" }, reason: "x" }]).rejected).toEqual(["unknown_candidate"]);
    expect(v([{ op: "remove_stop", index: 0, reason: "x", name: "Cafe" }]).rejected).toEqual(["invalid_op"]);
    expect(v([{ op: "remove_stop", index: 9, reason: "x" }]).rejected).toEqual(["bad_index"]);
    const three = [0, 4, 0].map((index) => ({ op: "avoid_segment", leg: index, reason: "x" }));
    const r = v(three);
    expect(r.ops).toHaveLength(2);
    expect(r.rejected).toContain("too_many_ops");
  });
  it("accepts a valid op and ignores noop", () => {
    expect(v([{ op: "remove_stop", index: 0, reason: "r" }, { op: "noop", reason: "fits" }]).ops).toHaveLength(1);
  });
  it("rejects a reorder when any stop is protected", () => {
    expect(v([{ op: "reorder", order: [4, 3, 2, 1, 0], reason: "x" }]).rejected).toEqual(["protected_stop"]);
  });
});

describe("proposeOps + applyOps", () => {
  it("replaces an excluded stop with the best allowed spare, never an excluded or disliked one", () => {
    const f = feat([stop("a", "park", { excluded: true }), stop("b", "food")], {}, { excludeCategories: ["park"], focusKinds: ["museum"] });
    const ops = proposeOps(detectDefects(f), { features: f, pool });
    expect(ops[0]).toMatchObject({ op: "replace_stop", index: 0, with: { candidate_id: "p4" } });
    expect(applyOps(["a", "b"], ops.slice(0, 1)).stopIds).toEqual(["p4", "b"]);
  });
  it("overshoot removes a stop", () => {
    const f = feat([stop("a", "park", { detourMin: 2 }), stop("b", "park", { detourMin: 30 })], { totalMin: 70 }, { askedMin: 30 });
    const ops = proposeOps(detectDefects(f), { features: f, pool });
    expect(applyOps(["a", "b"], ops).stopIds).toEqual(["a"]);
  });
  it("set_finish and avoid_segment are reported, not baked into the stop list", () => {
    const f = feat([stop("a", "park", { legBackWayM: 100 }), stop("h", "other", { lodging: true })], { backWayM: 100, backWayShare: 0.5 });
    const res = applyOps(["a", "h"], validateOps(proposeOps(detectDefects(f), { features: f, pool }), { features: f, pool }).ops);
    expect(res.finishId).toBe("h");
    expect(res.avoidLegs).toEqual([0]);
    expect(res.stopIds).toEqual(["a", "h"]);
  });
  it("a loop that repeats is reordered", () => {
    const f = feat([stop("a"), stop("b"), stop("c")], { repeatedKm: 1 }, { loop: true });
    expect(variantC(f, pool)?.applied.stopIds).toEqual(["c", "b", "a"]);
  });
});

describe("variantC", () => {
  it("is null when no detector fires", () => {
    expect(variantC(feat([stop("a", "food")]), pool)).toBeNull();
  });
  it("is null when the only defect has no valid fix (no spare to replace a pinned-safe stop)", () => {
    const f = feat([stop("a", "park", { excluded: true })], {}, { excludeCategories: ["park"] });
    expect(variantC(f, [{ id: "x", category: "park", excluded: true }])).toBeNull();
  });
});
