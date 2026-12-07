import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACTIVE_WALK_KEY,
  ACTIVE_WALK_MAX_AGE_MS,
  clearActiveWalk,
  loadActiveWalk,
  saveActiveWalk,
  type ActiveWalkSnapshot,
} from "@/lib/walk/active-walk-store";
import { PlannerBridge, parseView } from "@/lib/shell/planner-bridge";

const snap = (): Omit<ActiveWalkSnapshot, "savedAt"> => ({
  plan: { orderedAttractions: [], segments: [], totalDistanceMeters: 0, totalMinutes: 0, feasible: true, droppedAttractions: [] },
  geometry: [
    { lat: 1, lng: 1 },
    { lat: 1.1, lng: 1.1 },
  ],
  input: { origin: { lat: 1, lng: 1 }, availableMinutes: 60, walkingPaceMinPerKm: 12, radiusMeters: 1000 } as never,
  visitedIds: ["a"],
  startedAt: 1,
  lastFix: null,
});

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

describe("active walk store", () => {
  it("round-trips a fresh snapshot", () => {
    saveActiveWalk(snap(), 1_000);
    expect(loadActiveWalk(2_000)?.visitedIds).toEqual(["a"]);
  });

  it("keeps the walk's totals so a reload does not forget the legs before the last change of route", () => {
    saveActiveWalk({ ...snap(), walkBeganAt: 500, legsBefore: { minutes: 12.5, meters: 840 }, legOffsetMin: 3 }, 1_000);
    const loaded = loadActiveWalk(2_000)!;
    expect(loaded.walkBeganAt).toBe(500);
    expect(loaded.legsBefore).toEqual({ minutes: 12.5, meters: 840 });
    expect(loaded.legOffsetMin).toBe(3);
    // An older snapshot, written before these fields existed, still loads.
    saveActiveWalk(snap(), 1_000);
    expect(loadActiveWalk(2_000)?.legsBefore).toBeUndefined();
  });

  it("drops (and clears) a snapshot older than 2 hours", () => {
    saveActiveWalk(snap(), 1_000);
    expect(loadActiveWalk(1_000 + ACTIVE_WALK_MAX_AGE_MS + 1)).toBeNull();
    expect(localStorage.getItem(ACTIVE_WALK_KEY)).toBeNull();
  });

  it("ignores garbage and a route with no geometry", () => {
    localStorage.setItem(ACTIVE_WALK_KEY, "{nope");
    expect(loadActiveWalk()).toBeNull();
    saveActiveWalk({ ...snap(), geometry: [] }, 1_000);
    expect(loadActiveWalk(1_001)).toBeNull();
  });

  it("clear removes it", () => {
    saveActiveWalk(snap(), 1_000);
    clearActiveWalk();
    expect(loadActiveWalk(1_001)).toBeNull();
  });
});

describe("shell bridge", () => {
  it("parses views, defaulting to home", () => {
    expect(parseView("walks")).toBe("walks");
    expect(parseView("nope")).toBe("home");
    expect(parseView(null)).toBe("home");
  });

  it("notifies only on a real change", () => {
    const bridge = new PlannerBridge();
    const listener = vi.fn();
    bridge.subscribe(listener);
    bridge.publish({ walkLive: true });
    bridge.publish({ walkLive: true });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(bridge.getState().walkLive).toBe(true);
  });
});

describe("active walk store: the plan state", () => {
  it("round-trips the walk's plan state, so a reload keeps its constraints and its first stops", async () => {
    const { seedPlanState, applyOps } = await import("@/lib/walk/plan-state");
    const a = { id: "a", name: "A", coordinates: { lat: 1, lng: 1 }, category: "museum" as const, avgVisitMinutes: 5, tags: {} };
    const planState = applyOps(seedPlanState({ orderedAttractions: [a] }, { origin: { lat: 1, lng: 1 } }, 1), [{ op: "set_budget", minutes: 30 }, { op: "exclude_category", category: "park" }], 1).state;
    saveActiveWalk({ ...snap(), planState }, 1_000);
    const back = loadActiveWalk(2_000)?.planState;
    expect(back?.hard.budget).toEqual({ minutes: 30, fromMs: 1 });
    expect(back?.hard.excludedCategories).toEqual(["park"]);
    expect(back?.baseline.map((s) => s.id)).toEqual(["a"]);
  });
});

describe("a walk closed mid-way is recorded on the next open (D5)", () => {
  it("returns an abandoned walk once, with the next stop not reached, and clears it", async () => {
    const { takeAbandonedWalk } = await import("@/lib/walk/active-walk-store");
    const plan = { ...snap().plan, orderedAttractions: [{ id: "a" }, { id: "b" }, { id: "c" }] } as never;
    saveActiveWalk({ ...snap(), plan, walkId: "w1", visitedIds: ["a"], startedAt: 1_000, walkBeganAt: 1_000, legsBefore: { minutes: 5, meters: 300 } }, 1_000 + 20 * 60_000);
    const later = 1_000 + 20 * 60_000 + ACTIVE_WALK_MAX_AGE_MS + 1;
    expect(takeAbandonedWalk(later)).toEqual({ walkId: "w1", startedAt: new Date(1_000).toISOString(), minutes: 25, lastStopIndex: 1 });
    expect(localStorage.getItem(ACTIVE_WALK_KEY)).toBeNull();
    expect(takeAbandonedWalk(later)).toBeNull();
  });

  it("leaves a walk young enough to resume alone, and skips one never saved as a walk or under a minute", async () => {
    const { takeAbandonedWalk } = await import("@/lib/walk/active-walk-store");
    saveActiveWalk({ ...snap(), walkId: "w1", startedAt: 1_000 }, 100_000);
    expect(takeAbandonedWalk(200_000)).toBeNull();
    expect(localStorage.getItem(ACTIVE_WALK_KEY)).not.toBeNull();
    saveActiveWalk({ ...snap(), walkId: null, startedAt: 0 }, 60 * 60_000);
    expect(takeAbandonedWalk(60 * 60_000 + ACTIVE_WALK_MAX_AGE_MS + 1)).toBeNull();
    saveActiveWalk({ ...snap(), walkId: "w1", startedAt: 1_000 }, 1_000 + 10_000);
    expect(takeAbandonedWalk(1_000 + ACTIVE_WALK_MAX_AGE_MS + 20_000)).toBeNull();
  });
});
