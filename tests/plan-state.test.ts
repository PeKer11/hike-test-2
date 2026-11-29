import { describe, expect, it } from "vitest";

import type { Attraction } from "@/lib/types";
import { applyOps, remainingBudgetMin, seedPlanState, withStops } from "@/lib/walk/plan-state";

const at = (id: string, lat: number, category: Attraction["category"] = "museum"): Attraction => ({
  id,
  name: id.toUpperCase(),
  coordinates: { lat, lng: 34.78 },
  category,
  avgVisitMinutes: 10,
  tags: {},
});
const A = at("a", 32.09);
const B = at("b", 32.1);
const origin = { lat: 32.08, lng: 34.78 };
const T0 = 1_000_000;
const seed = (over: { maxEnd?: number; budgetMin?: number } = {}) =>
  seedPlanState({ orderedAttractions: [A, B] }, { origin, maxEndDistanceFromOriginMeters: over.maxEnd }, T0, { budgetMin: over.budgetMin });
const ids = (s: { stops: Array<{ id: string }> }) => s.stops.map((x) => x.id);

describe("seedPlanState", () => {
  it("starts with the walk's stops as both the stops and the baseline, nothing excluded", () => {
    const s = seed();
    expect(ids(s)).toEqual(["a", "b"]);
    expect(s.baseline.map((x) => x.id)).toEqual(["a", "b"]);
    expect(s.hard).toEqual({ keepIds: [], excludedCategories: [], excludedPlaces: [] });
  });

  it("a walk built to end at the start is a loop; a stated time is a budget from now", () => {
    const s = seed({ maxEnd: 0, budgetMin: 45 });
    expect(s.hard.loop).toBe(true);
    expect(s.hard.budget).toEqual({ minutes: 45, fromMs: T0 });
  });
});

describe("applyOps", () => {
  it("set_loop never touches the stops", () => {
    const s = applyOps(seed(), [{ op: "set_loop", on: true }], T0).state;
    expect(s.hard.loop).toBe(true);
    expect(ids(s)).toEqual(["a", "b"]);
  });

  it("keep_same_places brings back the baseline minus what was visited and what the walker removed", () => {
    const one = withStops(seed(), [at("k", 32.2)]); // a rebuild swapped both stops for another place
    expect(ids(applyOps(one, [{ op: "keep_same_places" }], T0).state)).toEqual(["a", "b"]);
    expect(ids(applyOps(one, [{ op: "keep_same_places" }], T0, { visitedIds: ["a"] }).state)).toEqual(["b"]);
    const removed = applyOps(seed(), [{ op: "remove", stopNo: 2 }], T0).state;
    expect(ids(applyOps(removed, [{ op: "keep_same_places" }], T0).state)).toEqual(["a"]);
  });

  it("an excluded kind cannot be added or swapped in; the refusal is logged and nothing changes", () => {
    const s = applyOps(seed(), [{ op: "exclude_category", category: "park" }], T0).state;
    const garden = { name: "Garden", coordinates: { lat: 32.11, lng: 34.78 }, category: "park" as const };
    const r = applyOps(s, [{ op: "add", place: garden }, { op: "replace", stopNo: 1, place: garden }], T0);
    expect(r.rejected.map((x) => x.why)).toEqual(["excluded category park", "excluded category park"]);
    expect(ids(r.state)).toEqual(["a", "b"]);
    expect(r.state.log.map((l) => l.outcome)).toEqual(["applied", "rejected", "rejected"]);
  });

  it("an added place is kept (pinned); an excluded place is refused by id or within 40 m", () => {
    const cafe = { name: "Cafe", coordinates: { lat: 32.12, lng: 34.78 } };
    const added = applyOps(seed(), [{ op: "add", place: cafe }], T0).state;
    expect(added.stops).toHaveLength(3);
    expect(added.hard.keepIds).toEqual([added.stops[2].id]);
    const banned = applyOps(seed(), [{ op: "exclude_place", place: cafe }], T0).state;
    const near = { name: "Cafe again", coordinates: { lat: 32.1201, lng: 34.78 } };
    expect(applyOps(banned, [{ op: "add", place: near }], T0).rejected[0].why).toBe("excluded place");
  });

  it("a budget counts down from when it was said; relax drops it", () => {
    const s = applyOps(seed(), [{ op: "set_budget", minutes: 30 }], T0).state;
    expect(remainingBudgetMin(s, T0 + 10 * 60_000)).toBe(20);
    expect(remainingBudgetMin(applyOps(s, [{ op: "relax", what: "budget" }], T0).state, T0)).toBeUndefined();
    expect(remainingBudgetMin(seed(), T0)).toBeUndefined();
  });

  it("caps the log at 20 lines", () => {
    const many = Array.from({ length: 30 }, () => ({ op: "set_loop" as const, on: true }));
    expect(applyOps(seed(), many, T0).state.log).toHaveLength(20);
  });
});
