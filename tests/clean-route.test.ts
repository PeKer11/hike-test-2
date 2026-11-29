import { describe, expect, it, vi } from "vitest";
import type { Coordinates } from "@/lib/types";
import { buildCleanRoute, buildLoopRoute, type AvoidPolygons } from "@/lib/walk/clean-route";
import { haversineDistance } from "@/lib/utils/geo";
import { validatePlan } from "@/lib/walk/plan-validator";
import { seedPlanState } from "@/lib/walk/plan-state";
import { FALAFEL, GAN_MEIR, NORTH, START, ladder } from "./helpers/ladder";

const p = (lat: number, lng: number): Coordinates => ({ lat, lng });
const origin = p(32, 34);
const stop = p(32.01, 34);
const outAndBack = [origin, stop, origin];
const loop = [origin, stop, p(32.01, 34.012), p(32, 34.012), origin];

describe("buildCleanRoute", () => {
  it("returns the plain route when noRepeat is off, without retrying", async () => {
    const route = vi.fn().mockResolvedValue(outAndBack);
    const r = await buildCleanRoute({ waypoints: [origin, stop, origin], route, noRepeat: false });
    expect(route).toHaveBeenCalledTimes(1);
    expect(r.quality.repeatedKm).toBeGreaterThan(0.8);
  });

  it("re-routes around a repeated street and keeps the cleaner route", async () => {
    const route = vi.fn(async (_w: Coordinates[], avoid: AvoidPolygons | null) => (avoid ? loop : outAndBack));
    const r = await buildCleanRoute({ waypoints: [origin, stop, origin], route, noRepeat: true });
    expect(route).toHaveBeenCalledTimes(2);
    expect(r.quality.repeatedKm).toBe(0);
    expect(r.geometry).toBe(loop);
  });

  it("keeps the original route when the retry finds no path", async () => {
    const route = vi.fn(async (_w: Coordinates[], avoid: AvoidPolygons | null) => {
      if (avoid) throw new Error("no route");
      return outAndBack;
    });
    const r = await buildCleanRoute({ waypoints: [origin, stop, origin], route, noRepeat: true });
    expect(r.geometry).toBe(outAndBack);
  });
});

describe("a loop on real streets (the ladder)", () => {
  const stops = [GAN_MEIR, FALAFEL];

  it("documents why the whole-route retry fails: both legs move together and the walk still repeats", async () => {
    const r = await buildCleanRoute({ waypoints: [START, ...stops, START], route: ladder(), noRepeat: true });
    expect(r.quality.repeatedKm).toBeGreaterThanOrEqual(0.6);
  });

  it("goes out on one street and comes home on another", async () => {
    const route = vi.fn(ladder());
    const r = await buildLoopRoute({ origin: START, stops, returnTo: START, route });
    expect(r.quality.repeatedKm).toBeLessThanOrEqual(0.05);
    expect(haversineDistance(r.geometry[r.geometry.length - 1], START)).toBeLessThanOrEqual(50);
    expect(r.quality.closesLoop).toBe(true);
    expect(route.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("closes at the real start when the walker stands elsewhere", async () => {
    const here = { lat: NORTH, lng: 34.9524 }; // ~600 m east of the start
    const r = await buildLoopRoute({ origin: here, stops: [FALAFEL], returnTo: START, route: ladder() });
    expect(haversineDistance(r.geometry[r.geometry.length - 1], START)).toBeLessThanOrEqual(50);
    expect(r.quality.closesLoop).toBe(true);
    expect(r.closingM).toBeGreaterThan(800);
  });

  it("keeps the way home off the street just walked out on", async () => {
    const here = GAN_MEIR;
    const walked = await ladder()([START, here]);
    const r = await buildLoopRoute({ origin: here, stops: [FALAFEL], returnTo: START, avoidTrack: walked, route: ladder() });
    const midWalked = { lat: NORTH, lng: 34.9476 };
    expect(r.geometry.every((pt) => haversineDistance(pt, midWalked) > 30)).toBe(true);
  });

  it("on a true dead end the walk still repeats, and the gate says so", async () => {
    const route = vi.fn(ladder({ deadEnd: true }));
    const r = await buildLoopRoute({ origin: START, stops, returnTo: START, route });
    expect(r.quality.repeatedKm).toBeGreaterThanOrEqual(0.6);
    expect(route.mock.calls.length).toBeLessThanOrEqual(4);
    const attractions = [{ id: "g", name: "Gan Meir", coordinates: GAN_MEIR, category: "park" as const, avgVisitMinutes: 5, tags: {} }];
    const state = seedPlanState({ orderedAttractions: attractions }, { origin: START, maxEndDistanceFromOriginMeters: 0 }, 0);
    const plan = { orderedAttractions: attractions, segments: [], totalDistanceMeters: 1800, totalMinutes: 30, feasible: true, droppedAttractions: [], geometry: r.geometry };
    expect(validatePlan(plan, state, 0).map((v) => v.kind)).toEqual(["retrace"]);
  });
});
