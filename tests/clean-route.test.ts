import { describe, expect, it, vi } from "vitest";
import type { Coordinates } from "@/lib/types";
import { buildCleanRoute, buildLoopRoute, type AvoidPolygons } from "@/lib/walk/clean-route";
import { haversineDistance } from "@/lib/utils/geo";
import { validatePlan } from "@/lib/walk/plan-validator";
import { seedPlanState } from "@/lib/walk/plan-state";
import { FALAFEL, GAN_MEIR, NORTH, SOUTH, START, ladder } from "./helpers/ladder";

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

describe("the street already walked (round 5, review)", () => {
  const west = { lat: NORTH, lng: 34.9476 };

  it("the way out avoids it too, not only the way home", async () => {
    // Walked from the start to Gan Meir; now asked to go back through a stop at the first rung and loop home.
    const walked = await ladder()([START, GAN_MEIR]);
    const route = vi.fn(ladder({ touch: true }));
    const r = await buildLoopRoute({ origin: GAN_MEIR, stops: [{ lat: SOUTH, lng: 34.9476 }], returnTo: START, avoidTrack: walked, route });
    const alongWalked = { lat: NORTH, lng: 34.9484 };
    expect(r.geometry.every((pt) => haversineDistance(pt, alongWalked) > 30)).toBe(true);
    expect(route.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("when the way out cannot avoid it, a route still comes back", async () => {
    const walked = await ladder()([START, GAN_MEIR]);
    const r = await buildLoopRoute({ origin: GAN_MEIR, stops: [west], returnTo: START, avoidTrack: walked, route: ladder({ deadEnd: true, touch: true }) });
    expect(r.geometry.length).toBeGreaterThan(2);
    expect(r.quality.repeatedKm).toBeGreaterThan(0);
  });

  it("with sparse track points and a router that blocks every touching edge, a way out that crosses the walked street still routes", async () => {
    // The walked line goes down a rung and along the south street; the next stop is on the far side of that rung.
    const walked = [START, { lat: NORTH, lng: 34.9492 }, { lat: SOUTH, lng: 34.9492 }, { lat: SOUTH, lng: 34.9524 }];
    const here = walked[walked.length - 1];
    const r = await buildLoopRoute({ origin: here, stops: [{ lat: NORTH, lng: 34.9476 }], returnTo: START, avoidTrack: walked, route: ladder({ touch: true }) });
    expect(haversineDistance(r.geometry[r.geometry.length - 1], START)).toBeLessThanOrEqual(50);
    expect(haversineDistance(r.geometry[0], here)).toBeLessThanOrEqual(5);
  });
});

describe("how far the way out may be bent", () => {
  const here = { lat: NORTH, lng: 34.9492 };
  const next = { lat: NORTH, lng: 34.9524 };
  const walked = [START, here];
  const mid = (a: Coordinates, b: Coordinates, northDeg: number) => ({ lat: (a.lat + b.lat) / 2 + northDeg, lng: (a.lng + b.lng) / 2 });
  /** Straight legs; the first leg, when steered, bows north by `bow` degrees. */
  const bowed = (bow: number) =>
    vi.fn(async (w: Coordinates[], avoid: AvoidPolygons | null) => (w.length === 2 && w[1] === next && avoid ? [w[0], mid(w[0], w[1], bow), w[1]] : w));

  it("a steered way out far longer than the plain one is not worth it: the plain one is used", async () => {
    const route = bowed(0.003); // ~730 m for a 300 m leg
    const r = await buildLoopRoute({ origin: here, stops: [next], returnTo: START, avoidTrack: walked, route });
    expect(r.geometry.some((p) => p.lat > NORTH + 0.001)).toBe(false);
    expect(route.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("a modest one is kept", async () => {
    const r = await buildLoopRoute({ origin: here, stops: [next], returnTo: START, avoidTrack: walked, route: bowed(0.0006) });
    expect(r.geometry.some((p) => p.lat > NORTH + 0.0005)).toBe(true);
  });
});

describe("the way out of a loop does not walk a street twice either (review S7)", () => {
  const a = { lat: NORTH, lng: 34.9476 };
  const line = (lng: number): Coordinates => ({ lat: NORTH, lng });
  // Out to the far stop and back along the same 600 m to the near one; told to avoid it, the way back goes south.
  const doubled = [START, line(34.949), line(34.9525), line(34.949), a];
  const clean = [START, line(34.949), line(34.9525), { lat: SOUTH, lng: 34.9525 }, { lat: SOUTH, lng: 34.9476 }, a];
  const router = (steer: (out: boolean) => Coordinates[]) =>
    vi.fn(async (w: Coordinates[], avoid: AvoidPolygons | null) => (w.length === 3 ? steer(!avoid) : w));

  it("takes the steered way out when it exists", async () => {
    const route = router((plain) => (plain ? doubled : clean));
    const r = await buildLoopRoute({ origin: START, stops: [line(34.9525), a], returnTo: START, route });
    expect(r.geometry.some((p) => p.lat === SOUTH)).toBe(true);
  });

  it("keeps the plain way out when avoiding the repeat bends it far longer", async () => {
    const far = [START, { lat: NORTH + 0.02, lng: 34.949 }, line(34.9525), a];
    const route = router((plain) => (plain ? doubled : far));
    const r = await buildLoopRoute({ origin: START, stops: [line(34.9525), a], returnTo: START, route });
    expect(r.geometry.some((p) => p.lat > NORTH + 0.01)).toBe(false);
  });
});

describe("the way out's retry does not use up the way home's tries (re-review SHOULD 8)", () => {
  it("both sides of a different way home are still tried", async () => {
    const far = { lat: NORTH, lng: 34.9525 };
    const near = { lat: NORTH, lng: 34.9476 };
    const doubled = [START, far, near];
    let vias = 0;
    const route = vi.fn(async (w: Coordinates[]) => {
      if (w.length === 3 && w[0] === START) return doubled; // the way out doubles back, steered or not
      if (w.length === 2) return [near, far, START]; // home along the same street
      vias += 1;
      return vias === 1 ? [near, far, START] : [near, { lat: SOUTH, lng: 34.9476 }, { lat: SOUTH, lng: 34.946 }, START];
    });
    await buildLoopRoute({ origin: START, stops: [far, near], returnTo: START, route });
    expect(vias).toBe(2);
  });
});
