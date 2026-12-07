import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Coordinates, WalkPlan } from "@/lib/types";
import { corridorLine, corridorQuery, isBackWay, measureBackWays, parseBackWays, worthComparing, type BackWay } from "@/lib/walk/back-ways";
import { anchoredWaypoints, canSwapNow, comfortAvoidPolygons, comfortPlan, decideComfort, enoughGain, type ComfortMeasure } from "@/lib/walk/route-comfort";
import { checkComfort, comfortApplies, comfortWaypoints, readStreetPrefs } from "@/lib/walk/route-comfort-client";
import { runComfort } from "@/lib/walk/route-comfort-run";
import type { OrsDirectionsRequest, OrsDirectionsResponse } from "@/lib/types/ors";
import { comfortCopy } from "@/lib/walk/comfort-copy";
import { localProjector } from "@/lib/walk/route-frame";
import { at } from "./helpers/discovery";

function encodeValue(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = "";
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  return out + String.fromCharCode(v + 63);
}
function encode(points: Coordinates[]): string {
  let prevLat = 0;
  let prevLng = 0;
  let out = "";
  for (const p of points) {
    const lat = Math.round(p.lat * 1e5);
    const lng = Math.round(p.lng * 1e5);
    out += encodeValue(lat - prevLat) + encodeValue(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}

/** 1 km east. An alley runs alongside its 200 m to 400 m stretch; a stop sits at 500 m. */
const ROUTE: Coordinates[] = [at(0, 0), at(500, 0), at(1000, 0)];
const ALLEY: BackWay = { path: [at(200, 0), at(400, 0)] };
const STOP = at(500, 0);
const AROUND: Coordinates[] = [at(0, 0), at(190, 0), at(200, 30), at(400, 30), at(410, 0), at(500, 0), at(1000, 0)];

describe("classifier", () => {
  it.each([
    [{ highway: "service", service: "alley" }, true],
    [{ highway: "service", service: "driveway" }, true],
    [{ highway: "service", service: "parking_aisle" }, true],
    [{ highway: "service" }, false],
    [{ highway: "service", service: "emergency_access" }, false],
    [{ highway: "footway", access: "private" }, true],
    [{ highway: "residential", access: "customers" }, true],
    [{ highway: "residential", access: "destination" }, true],
    [{ highway: "footway", access: "no" }, true],
    [{ highway: "footway", access: "private", foot: "yes" }, false],
    [{ highway: "corridor" }, true],
    [{ highway: "footway", indoor: "yes" }, true],
    [{ highway: "footway", covered: "yes" }, true],
    [{ highway: "footway", tunnel: "yes" }, true],
    [{ highway: "residential", tunnel: "yes" }, false],
    [{ highway: "residential" }, false],
    [{ highway: "footway", access: "yes" }, false],
    [{ amenity: "cafe", access: "private" }, false],
  ])("%j -> %s", (tags, expected) => {
    expect(isBackWay(tags as Record<string, string>)).toBe(expected);
  });

  it("keeps only back-ways that have a line", () => {
    const ways = parseBackWays([
      { type: "way", tags: { highway: "service", service: "alley" }, geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 1.001 }] },
      { type: "way", tags: { highway: "residential" }, geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 1.001 }] },
      { type: "way", tags: { highway: "service", service: "alley" } },
      { type: "node", tags: { highway: "service", service: "alley" } },
    ]);
    expect(ways).toHaveLength(1);
  });

  it("asks Overpass once, about every kind, around the route", () => {
    const q = corridorQuery(ROUTE);
    expect(q).toContain("alley|driveway|parking_aisle");
    expect(q).toContain("private|no|customers|destination");
    expect(q).toContain('"highway"="corridor"');
    expect(q).toContain('"indoor"="yes"');
    expect(q).toContain('"covered"="yes"');
    expect(q).toContain('"tunnel"="yes"');
    expect(q).toContain("around:150");
  });
});

describe("measure", () => {
  it("counts the stretch on or within 8 m of a back-way", () => {
    const m = measureBackWays(ROUTE, [ALLEY]);
    expect(m.routeM).toBeGreaterThan(995);
    expect(m.backWayM).toBeGreaterThan(180);
    expect(m.backWayM).toBeLessThan(225);
    expect(m.runs).toBe(1);
  });

  it("does not count passing a driveway mouth", () => {
    const driveway: BackWay = { path: [at(500, 0), at(500, 60)] }; // runs across the street
    const m = measureBackWays(ROUTE, [driveway]);
    expect(m.backWayM).toBe(0);
    expect(m.runs).toBe(0);
  });

  it("does not count a back-way shorter than 30 m, even along the route", () => {
    expect(measureBackWays(ROUTE, [{ path: [at(500, 3), at(525, 3)] }]).backWayM).toBe(0);
  });

  it("counts walking along an alley, but not its mouth", () => {
    const m = measureBackWays(ROUTE, [ALLEY]);
    expect(m.backWayM).toBeGreaterThan(180);
    // 200 m of alley, minus 12 m at each end, plus the 8 m reach.
    expect(m.backWayM).toBeLessThan(200);
    expect(m.lines).toHaveLength(1);
  });

  it("does not count a way 30 m off", () => {
    expect(measureBackWays(AROUND, [ALLEY]).backWayM).toBeLessThan(25);
  });

  it("counts a stretch outside the fetched corridor as back-way", () => {
    const far: Coordinates[] = [at(0, 0), at(0, 400), at(1000, 400), at(1000, 0)];
    const m = measureBackWays(far, [], ROUTE);
    expect(m.backWayM).toBeGreaterThan(900);
  });
});

describe("when a comparison is worth one call", () => {
  it("fires over 80 m or 10% by day, 40 m or 5% at night", () => {
    expect(worthComparing(81, 5000, false)).toBe(true);
    expect(worthComparing(80, 5000, false)).toBe(false);
    expect(worthComparing(60, 500, false)).toBe(true); // 12%
    expect(worthComparing(41, 5000, true)).toBe(true);
    expect(worthComparing(40, 5000, true)).toBe(false);
    expect(worthComparing(30, 500, true)).toBe(true); // 6%
    expect(worthComparing(0, 500, true)).toBe(false);
  });
});

describe("caps", () => {
  const original: ComfortMeasure = { distanceM: 2000, backWayM: 300, runs: 3 };
  const base = { original, paceMinPerKm: 15, planTotalMinutes: 60, availableMinutes: 90 };
  const cand = (distanceM: number, backWayM = 20): ComfortMeasure => ({ distanceM, backWayM, runs: 1 });

  it("balanced: at most 8% and 4 min", () => {
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(2160) }).accept).toBe(true); // +8%, 2.4 min
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(2161) })).toEqual({ accept: false, reason: "share" });
    // +7% but 5 min at a slow pace
    expect(decideComfort({ ...base, paceMinPerKm: 36, level: "balanced", candidate: cand(2140) })).toEqual({ accept: false, reason: "minutes" });
  });

  it("main: at most 15% and 8 min", () => {
    expect(decideComfort({ ...base, level: "main", candidate: cand(2300) }).accept).toBe(true); // +15%, 4.5 min
    expect(decideComfort({ ...base, level: "main", candidate: cand(2301) }).accept).toBe(false);
    expect(decideComfort({ ...base, paceMinPerKm: 30, level: "main", candidate: cand(2290) })).toEqual({ accept: false, reason: "minutes" }); // 8.7 min
    // a detour balanced refuses, main takes
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(2250) }).accept).toBe(false);
    expect(decideComfort({ ...base, level: "main", candidate: cand(2250) }).accept).toBe(true);
  });

  it("shortest never detours", () => {
    expect(decideComfort({ ...base, level: "shortest", candidate: cand(1500) })).toEqual({ accept: false, reason: "level" });
  });

  it("refuses a route that no longer fits the walker's time", () => {
    // +80 m, 1.2 min, over by 0.2 min
    expect(decideComfort({ ...base, level: "balanced", planTotalMinutes: 89, candidate: cand(2080) })).toEqual({ accept: false, reason: "time-limit" });
    expect(decideComfort({ ...base, level: "balanced", planTotalMinutes: 88.7, candidate: cand(2080) }).accept).toBe(true);
  });

  it("refuses a route with no fewer back-way metres", () => {
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(2050, 300) })).toEqual({ accept: false, reason: "not-fewer" });
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(2050, 400) }).accept).toBe(false);
    // a gain of a few metres is measuring noise, not an alley
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(2050, 290) }).accept).toBe(false);
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(2050, 280) }).accept).toBe(true);
  });

  it("refuses a candidate more than 5% shorter: the waypoints did not match the original", () => {
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(1890) })).toEqual({ accept: false, reason: "mismatch" });
    expect(decideComfort({ ...base, level: "balanced", candidate: cand(1900) }).accept).toBe(true);
  });

  it("takes a shorter route even when the plan is already over its time", () => {
    expect(decideComfort({ ...base, level: "balanced", planTotalMinutes: 120, candidate: cand(1990) }).accept).toBe(true);
  });
});

describe("avoid polygons", () => {
  function nearestToStop(poly: number[][][][], stop: Coordinates): number {
    const { toXY } = localProjector(stop);
    let best = Infinity;
    for (const ring of poly.map((p) => p[0])) {
      const pts = ring.map(([lng, lat]) => toXY({ lat, lng }));
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy;
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (-a.x * dx - a.y * dy) / len2));
        best = Math.min(best, Math.hypot(a.x + t * dx, a.y + t * dy));
      }
    }
    return best;
  }

  const runsOf = (route: Coordinates[], ways: BackWay[]) => measureBackWays(route, ways).lines;
  const xy = (poly: number[][][][]) => {
    const { toXY } = localProjector(at(0, 0));
    return poly.flatMap((p) => p[0].map(([lng, lat]) => toXY({ lat, lng })));
  };

  it("never comes within 40 m of a stop, the start or the finish", () => {
    const route = [at(0, 0), at(500, 0), at(1000, 0)];
    // One long back-way along the whole route: through the start, the stop and the finish.
    const keep = [route[0], STOP, route[2]];
    const poly = comfortAvoidPolygons(runsOf(route, [{ path: [at(-100, 0), at(1100, 0)] }]), keep);
    expect(poly).not.toBeNull();
    for (const k of keep) expect(nearestToStop(poly!.coordinates, k)).toBeGreaterThanOrEqual(40 - 0.5);
  });

  it("leaves a back-way that lies wholly inside a stop's 40 m with no strip", () => {
    expect(comfortAvoidPolygons(runsOf(ROUTE, [{ path: [at(470, 0), at(530, 0)] }]), [STOP])).toBeNull();
  });

  it("uses 6 m half-width strips", () => {
    const poly = comfortAvoidPolygons(runsOf(ROUTE, [ALLEY]), [at(0, 0), STOP, at(1000, 0)])!;
    const ys = xy(poly.coordinates).map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(12, 0);
  });

  it("blocks no street that meets the alley at its mouth", () => {
    const poly = comfortAvoidPolygons(runsOf(ROUTE, [ALLEY]), [at(0, 0), STOP, at(1000, 0)])!;
    const xs = xy(poly.coordinates).map((p) => p.x);
    // The cross streets run north-south through x = 200 and x = 400.
    expect(Math.min(...xs)).toBeGreaterThan(200 + 10);
    expect(Math.max(...xs)).toBeLessThan(400 - 10);
  });

  it("comes only from the route's own back-way stretches, not from every way nearby", () => {
    const elsewhere: BackWay = { path: [at(200, 100), at(400, 100)] };
    const poly = comfortAvoidPolygons(runsOf(ROUTE, [ALLEY, elsewhere]), [at(0, 0), STOP, at(1000, 0)])!;
    for (const p of xy(poly.coordinates)) expect(Math.abs(p.y)).toBeLessThan(7);
  });
});

describe("runComfort", () => {
  const request = { waypoints: [at(0, 0), STOP, at(1000, 0)], geometry: ROUTE, level: "balanced" as const, night: false };
  const answer = (points: Coordinates[], distance: number) => ({ routes: [{ summary: { distance, duration: 600 }, geometry: encode(points), segments: [], way_points: [] }] });
  let directions: ReturnType<typeof vi.fn<(req: OrsDirectionsRequest) => Promise<OrsDirectionsResponse>>>;

  beforeEach(() => {
    directions = vi.fn().mockResolvedValue(answer(AROUND, 1043));
  });

  it("makes exactly one router call, and keeps an alternative with fewer back-way metres", async () => {
    const res = await runComfort(request, { fetchWays: async () => [ALLEY], directions });
    expect(directions).toHaveBeenCalledTimes(1);
    expect(res.candidate?.backWayM).toBeLessThan(res.backWayM);
    expect((directions.mock.calls[0][0].options?.avoid_polygons as { type: string }).type).toBe("MultiPolygon");
    expect(directions.mock.calls[0][0].profile).toBe("foot-walking");
  });

  it("passes the stops and the ends as the very same waypoints", async () => {
    await runComfort(request, { fetchWays: async () => [ALLEY], directions });
    expect(directions.mock.calls[0][0].coordinates).toHaveLength(3);
  });

  it('"shortest" measures but never calls the router', async () => {
    const res = await runComfort({ ...request, level: "shortest" }, { fetchWays: async () => [ALLEY], directions });
    expect(directions).not.toHaveBeenCalled();
    expect(res.backWayM).toBeGreaterThan(180);
    expect(res.candidate).toBeUndefined();
  });

  it("makes no router call when there is little back-way", async () => {
    const res = await runComfort(request, { fetchWays: async () => [{ path: [at(200, 0), at(240, 0)] }], directions });
    expect(directions).not.toHaveBeenCalled();
    expect(res.candidate).toBeUndefined();
  });

  it("drops an alternative that is not better, or that leaves the corridor", async () => {
    directions.mockResolvedValue(answer(ROUTE, 1000));
    expect((await runComfort(request, { fetchWays: async () => [ALLEY], directions })).candidate).toBeUndefined();
    directions.mockResolvedValue(answer([at(0, 0), at(0, 500), at(1000, 500), at(1000, 0)], 2000));
    expect((await runComfort(request, { fetchWays: async () => [ALLEY], directions })).candidate).toBeUndefined();
  });

  it("fails (so the original stays) when Overpass fails", async () => {
    await expect(runComfort(request, { fetchWays: async () => Promise.reject(new Error("overpass down")), directions })).rejects.toThrow();
    expect(directions).not.toHaveBeenCalled();
  });

  it("fails when the router fails", async () => {
    directions.mockRejectedValue(new Error("ORS 429"));
    await expect(runComfort(request, { fetchWays: async () => [ALLEY], directions })).rejects.toThrow();
    expect(directions).toHaveBeenCalledTimes(1);
  });

  it("fails on a timeout, in either step", async () => {
    const never = () => new Promise<never>(() => undefined);
    await expect(runComfort(request, { fetchWays: never, directions, timeoutMs: 20 })).rejects.toThrow("timeout");
    await expect(runComfort(request, { fetchWays: async () => [ALLEY], directions: never, timeoutMs: 20 })).rejects.toThrow("timeout");
  });
});

function plan(): WalkPlan {
  const attraction = (id: string, c: Coordinates) => ({ id, name: id, coordinates: c, category: "food" as const, avgVisitMinutes: 10, tags: {} });
  const a = attraction("cafe", STOP);
  const b = attraction("view", at(1000, 0));
  return {
    orderedAttractions: [a, b],
    segments: [
      { from: { name: "origin", coordinates: at(0, 0) }, to: a, distanceMeters: 500, walkingMinutes: 7.5 },
      { from: a, to: b, distanceMeters: 500, walkingMinutes: 7.5 },
    ],
    totalDistanceMeters: 1000,
    totalMinutes: 35,
    feasible: true,
    droppedAttractions: [],
    geometry: ROUTE,
  };
}

describe("checkComfort", () => {
  const server = (body: unknown, ok = true) => vi.fn().mockResolvedValue({ ok, json: async () => body });
  const good = {
    routeM: 1000,
    backWayM: 200,
    share: 0.2,
    runs: 1,
    candidate: { geometry: AROUND, distanceM: 1043, backWayM: 5, runs: 0 },
  };
  const args = (fetchFn: unknown, over: Record<string, unknown> = {}) => ({
    plan: plan(),
    geometry: ROUTE,
    prefs: { level: "balanced" as const, nightLit: true },
    availableMinutes: 60,
    paceMinPerKm: 15,
    nowMs: Date.UTC(2026, 11, 4, 9),
    fetchFn: fetchFn as typeof fetch,
    ...over,
  });

  it("swaps in a better route with the very same stops in the very same order", async () => {
    const original = plan();
    const out = await checkComfort(args(server(good), { plan: original }));
    expect(out?.swap).toBeDefined();
    const swapped = out!.swap!.plan;
    expect(swapped.orderedAttractions.map((s) => s.id)).toEqual(original.orderedAttractions.map((s) => s.id));
    expect(swapped.orderedAttractions).toBe(original.orderedAttractions);
    expect(swapped.geometry).toBe(AROUND);
    expect(swapped.totalDistanceMeters).toBeCloseTo(1043, 5);
    expect(swapped.totalMinutes).toBeCloseTo(35 + 0.645, 2);
    expect(out!.swap!.alleys).toBe(1);
    // The original plan object is untouched, which is what "to the shortest way" restores.
    expect(original.geometry).toBe(ROUTE);
    expect(original.totalDistanceMeters).toBe(1000);
  });

  it("keeps the original when the new route breaks the walker's time", async () => {
    const out = await checkComfort(args(server(good), { availableMinutes: 35.2 }));
    expect(out?.swap).toBeUndefined();
    expect(out?.backWayM).toBe(200); // the measure is still reported
  });

  it('with "shortest" sends the level so the server makes no router call, and swaps nothing', async () => {
    const fetchFn = server({ routeM: 1000, backWayM: 200, share: 0.2, runs: 1 });
    const out = await checkComfort(args(fetchFn, { prefs: { level: "shortest", nightLit: true } }));
    expect(JSON.parse(fetchFn.mock.calls[0][1].body).level).toBe("shortest");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(out?.swap).toBeUndefined();
  });

  it("makes one server call per build", async () => {
    const fetchFn = server(good);
    await checkComfort(args(fetchFn));
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("is null, with no line, when the server, Overpass or the router failed", async () => {
    expect(await checkComfort(args(server({ error: "x" }, false)))).toBeNull();
    expect(await checkComfort(args(vi.fn().mockRejectedValue(new Error("offline"))))).toBeNull();
    expect(await checkComfort(args(server({ nonsense: true })))).toBeNull();
  });

  it("is null on a timeout", async () => {
    const hang = vi.fn((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))));
    expect(await checkComfort(args(hang, { timeoutMs: 20 }))).toBeNull();
  });

  it("says it is night only at night and only when the walker wants lit streets", async () => {
    const night = Date.UTC(2026, 11, 4, 21);
    const f1 = server(good);
    await checkComfort(args(f1, { nowMs: night }));
    expect(JSON.parse(f1.mock.calls[0][1].body).night).toBe(true);
    const f2 = server(good);
    await checkComfort(args(f2, { nowMs: night, prefs: { level: "balanced", nightLit: false } }));
    expect(JSON.parse(f2.mock.calls[0][1].body).night).toBe(false);
    const f3 = server(good);
    await checkComfort(args(f3));
    expect(JSON.parse(f3.mock.calls[0][1].body).night).toBe(false);
  });

  it("builds the waypoints from the start, the stops and the finish", () => {
    expect(comfortWaypoints(plan(), ROUTE)).toEqual([ROUTE[0], STOP, ROUTE[2]]);
  });
});

describe("comfortPlan", () => {
  it("does not change the stops or the plan it was made from", () => {
    const p = plan();
    const next = comfortPlan(p, AROUND, 43, 0.6);
    expect(next.orderedAttractions).toBe(p.orderedAttractions);
    expect(p.segments[0].distanceMeters).toBe(500);
    expect(next.segments.reduce((s, x) => s + x.distanceMeters, 0)).toBeCloseTo(1043, 5);
  });
});

describe("which builds are looked at", () => {
  const base = { midWalk: false, autoResume: false, plan: plan() };
  it("looks at a plain pre-walk build", () => {
    expect(comfortApplies(base)).toBe(true);
    expect(comfortApplies({ ...base, rules: {} })).toBe(true);
  });
  it("leaves a line the walker or the chat picked alone: no server call is made", () => {
    expect(comfortApplies({ ...base, presetGeometry: ROUTE })).toBe(false);
  });
  it("leaves mid-walk, resumed, replayed and rule-bound builds alone", () => {
    expect(comfortApplies({ ...base, midWalk: true })).toBe(false);
    expect(comfortApplies({ ...base, autoResume: true })).toBe(false);
    expect(comfortApplies({ ...base, existingWalkId: "w1" })).toBe(false);
    expect(comfortApplies({ ...base, rules: { avoidStreets: ["x"] } })).toBe(false);
    expect(comfortApplies({ ...base, rules: { access: "stroller" } })).toBe(false);
  });
});

describe("the corridor", () => {
  it("is the very line Overpass is asked about, on a long winding route", () => {
    const winding = Array.from({ length: 400 }, (_, i) => at(i * 20, Math.sin(i / 8) * 120));
    const line = corridorLine(winding);
    expect(line.length).toBeLessThanOrEqual(60);
    const q = corridorQuery(winding);
    const queried = q.match(/around:150,([^)]*)\)/)![1].split(",").map(Number);
    expect(queried).toEqual(line.flatMap((p) => [Number(p.lat.toFixed(5)), Number(p.lng.toFixed(5))]));
  });
});

describe("swap timing", () => {
  const p = plan();
  const ok = { launchedPlan: p, currentPlan: p, phase: "planned" as const, requestId: 4, currentRequestId: 4 };
  it("swaps only the plan it was made for, before the walk starts", () => {
    expect(canSwapNow(ok)).toBe(true);
    expect(canSwapNow({ ...ok, phase: "walking" })).toBe(false);
    expect(canSwapNow({ ...ok, phase: "idle" })).toBe(false);
    expect(canSwapNow({ ...ok, currentPlan: plan() })).toBe(false);
    expect(canSwapNow({ ...ok, currentPlan: null })).toBe(false);
    expect(canSwapNow({ ...ok, currentRequestId: 5 })).toBe(false);
  });
});

describe("street settings", () => {
  const store = (v: string | null) => ({ getItem: () => v });
  it("default to balanced with lit streets at night", () => {
    expect(readStreetPrefs(store(null))).toEqual({ level: "balanced", nightLit: true });
    expect(readStreetPrefs(store("not json"))).toEqual({ level: "balanced", nightLit: true });
  });
  it("read what the settings saved", () => {
    expect(readStreetPrefs(store(JSON.stringify({ streetLevel: "shortest", nightLit: false })))).toEqual({ level: "shortest", nightLit: false });
    expect(readStreetPrefs(store(JSON.stringify({ streetLevel: "bogus" })))).toEqual({ level: "balanced", nightLit: true });
  });
});

describe("wording", () => {
  it("never says dangerous or safe, in either language", () => {
    const texts = (["en", "he"] as const).flatMap((l) => {
      const c = comfortCopy[l];
      return [c.settingsTitle, c.nightLit, c.restore, ...Object.values(c.levels), c.skipped(1, 0), c.skipped(3, 2.6), c.skipped(5, 0.4)];
    });
    for (const t of texts) expect(t).not.toMatch(/מסוכן|בטוח|dangerous|safe/i);
  });

  it("names the count and the extra minutes", () => {
    expect(comfortCopy.he.skipped(3, 2.6)).toBe("עקפנו 3 סמטאות (+3 דק׳)");
    expect(comfortCopy.he.skipped(1, 0)).toBe("עקפנו סמטה אחת");
    expect(comfortCopy.he.restore).toBe("לדרך הקצרה");
    expect(comfortCopy.en.skipped(2, 1)).toBe("Skipped 2 back alleys (+1 min)");
  });
});

describe("the chat's own walk and no-repeat walks (C3)", () => {
  const base = { midWalk: false, autoResume: false, plan: plan() };
  it("looks at the chat's fresh walk (its own checked line) and at a no-repeat walk", () => {
    expect(comfortApplies({ ...base, presetGeometry: ROUTE, aiDecided: true })).toBe(true);
    expect(comfortApplies({ ...base, rules: { noRepeat: true } })).toBe(true);
    expect(comfortApplies({ ...base, presetGeometry: ROUTE, aiDecided: true, rules: { noRepeat: true } })).toBe(true);
  });
  it("still leaves a replayed saved walk, a picked line, mid-walk and the other rules alone", () => {
    expect(comfortApplies({ ...base, presetGeometry: ROUTE })).toBe(false);
    expect(comfortApplies({ ...base, presetGeometry: ROUTE, aiDecided: true, existingWalkId: "w1" })).toBe(false);
    expect(comfortApplies({ ...base, presetGeometry: ROUTE, aiDecided: true, midWalk: true })).toBe(false);
    expect(comfortApplies({ ...base, presetGeometry: ROUTE, aiDecided: true, autoResume: true })).toBe(false);
    for (const rules of [{ avoidStreets: ["x"] }, { avoidDangerous: true }, { stayInArea: "park" }, { access: "stroller" }]) {
      expect(comfortApplies({ ...base, presetGeometry: ROUTE, aiDecided: true, rules })).toBe(false);
    }
  });
});

describe("anchors keep the line's shape (C3)", () => {
  // A loop: out along the alley street, round the far stop, back along another street.
  const LOOP: Coordinates[] = [at(0, 0), at(1000, 0), at(1000, 120), at(0, 120), at(0, 0)];
  const loopWaypoints = [at(0, 0), at(1000, 0), at(0, 0)];
  const alleyLine = [at(200, 0), at(400, 0)];

  it("takes anchors from the original line in order, none near the alley, and keeps both ends and the stop", () => {
    const out = anchoredWaypoints(LOOP, loopWaypoints, [alleyLine]);
    expect(out[0]).toEqual(at(0, 0));
    expect(out[out.length - 1]).toEqual(at(0, 0));
    expect(out.length).toBeGreaterThan(5);
    expect(out.length).toBeLessThanOrEqual(50);
    const { toXY } = localProjector(LOOP[0]);
    const xy = out.map(toXY);
    // The stop is still in the list, and the anchors after it run on the return street (y about 120), not the outbound one.
    const stopAt = xy.findIndex((p) => Math.abs(p.x - 1000) < 1 && Math.abs(p.y) < 1);
    expect(stopAt).toBeGreaterThan(0);
    const back = xy.slice(stopAt + 1, -1);
    expect(back.length).toBeGreaterThan(0);
    expect(back.some((p) => p.y > 100)).toBe(true);
    // Order along the line: every anchor on the outbound street comes before the stop.
    for (const p of xy.slice(1, stopAt)) expect(Math.abs(p.y)).toBeLessThan(1);
    // None within 30 m of the alley stretch.
    for (const p of xy) expect(p.x > 170 && p.x < 430 && Math.abs(p.y) < 30 && !(p.x === 0)).toBe(false);
  });

  it("never sends more than 45 anchors and 50 coordinates", () => {
    const long = Array.from({ length: 2001 }, (_, i) => at(i * 20, 0));
    const out = anchoredWaypoints(long, [at(0, 0), at(20000, 0), at(40000, 0)], []);
    expect(out.length).toBeLessThanOrEqual(50);
  });

  it("is used for the one router call only when the request is anchored, and the call count stays one", async () => {
    const answer = { routes: [{ summary: { distance: 1043, duration: 600 }, geometry: encode(AROUND), segments: [], way_points: [] }] };
    const req = { waypoints: [at(0, 0), STOP, at(1000, 0)], geometry: ROUTE, level: "balanced" as const, night: false };
    const plain = vi.fn().mockResolvedValue(answer);
    await runComfort(req, { fetchWays: async () => [ALLEY], directions: plain });
    expect(plain.mock.calls[0][0].coordinates).toHaveLength(3);
    const anchored = vi.fn().mockResolvedValue(answer);
    await runComfort({ ...req, anchored: true }, { fetchWays: async () => [ALLEY], directions: anchored });
    expect(anchored).toHaveBeenCalledTimes(1);
    expect(anchored.mock.calls[0][0].coordinates.length).toBeGreaterThan(3);
  });
});

describe("a way around an alley may not repeat more street or open a loop (C3)", () => {
  const orig = { distanceM: 3000, backWayM: 200, runs: 1 };
  const cand = { distanceM: 3050, backWayM: 0, runs: 0 };
  const i = { level: "balanced" as const, paceMinPerKm: 12, planTotalMinutes: 60, availableMinutes: 120 };
  it("rejects a line that repeats more", () => {
    expect(decideComfort({ ...i, original: { ...orig, repeatedKm: 0 }, candidate: { ...cand, repeatedKm: 0.3 } })).toEqual({ accept: false, reason: "repeats" });
    expect(decideComfort({ ...i, original: { ...orig, repeatedKm: 0.3 }, candidate: { ...cand, repeatedKm: 0.3 } }).accept).toBe(true);
  });
  it("rejects a loop that no longer closes", () => {
    expect(decideComfort({ ...i, original: { ...orig, closesLoop: true }, candidate: { ...cand, closesLoop: false } })).toEqual({ accept: false, reason: "loop" });
  });
  it("checkComfort measures both lines with the no-repeat measure", async () => {
    // The candidate doubles back over its own street (a 400 m out-and-back), the original does not.
    const doubled = [at(0, 0), at(500, 0), at(1000, 0), at(1000, 200), at(300, 200), at(300, 0), at(1000, 0)];
    const body = { routeM: 1000, backWayM: 200, share: 0.2, runs: 1, strictM: 0, candidate: { geometry: doubled, distanceM: 1040, backWayM: 0, runs: 0, strictM: 0 } };
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, json: async () => body });
    const out = await checkComfort({ plan: plan(), geometry: ROUTE, prefs: { level: "balanced", nightLit: false }, availableMinutes: 120, paceMinPerKm: 12, nowMs: 0, fetchFn: fetchFn as unknown as typeof fetch });
    expect(out?.swap).toBeUndefined();
  });
});

describe("the plan after a swap matches the new line (C3)", () => {
  it("totals and legs grow by exactly the new line's extra metres and minutes", () => {
    const p = plan();
    const next = comfortPlan(p, AROUND, 43, 0.86);
    expect(next.totalDistanceMeters).toBeCloseTo(1043, 6);
    expect(next.segments.reduce((s, x) => s + x.distanceMeters, 0)).toBeCloseTo(next.totalDistanceMeters, 6);
    expect(next.totalMinutes).toBeCloseTo(35.86, 6);
    expect(next.geometry).toBe(AROUND);
  });
});

describe("house steps (C4)", () => {
  it("counts unnamed steps with no foot mark, not named, foot-marked or public stairs", () => {
    expect(isBackWay({ highway: "steps" })).toBe(true);
    expect(isBackWay({ highway: "steps", access: "private" })).toBe(true);
    expect(isBackWay({ highway: "steps", name: "Stairs of the Cats" })).toBe(false);
    expect(isBackWay({ highway: "steps", foot: "yes" })).toBe(false);
    expect(isBackWay({ highway: "steps", foot: "designated" })).toBe(false);
    expect(isBackWay({ highway: "steps", foot: "permissive" })).toBe(false);
    expect(isBackWay({ highway: "steps", access: "private", foot: "yes" })).toBe(false);
  });
  it("asks Overpass for unnamed steps", () => {
    expect(corridorQuery(ROUTE)).toContain('way["highway"="steps"][!"name"]');
  });
  it("marks a parsed way as steps", () => {
    const ways = parseBackWays([{ type: "way", tags: { highway: "steps" }, geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 1.0001 }] }]);
    expect(ways[0].steps).toBe(true);
  });

  const STEPS: BackWay = { path: [at(300, 0), at(306, 0)], steps: true };
  const AROUND_STEPS: Coordinates[] = [at(0, 0), at(285, 0), at(290, 25), at(320, 25), at(325, 0), at(500, 0), at(1000, 0)];

  it("sees six metres of steps on the route, however short the way, and keeps it as a run", () => {
    const m = measureBackWays(ROUTE, [STEPS]);
    expect(m.stepsM).toBeGreaterThan(0);
    expect(m.strictM).toBeGreaterThan(0);
    expect(m.runs).toBe(1);
    expect(m.lines[0].length).toBeGreaterThanOrEqual(2);
    // The same length as a plain driveway is ignored (under 30 m).
    expect(measureBackWays(ROUTE, [{ path: STEPS.path }]).backWayM).toBe(0);
  });

  it("always asks for a compare when there are steps, and builds a strip around them", () => {
    expect(worthComparing(20, 1000, false, 0)).toBe(false);
    expect(worthComparing(20, 1000, false, 20)).toBe(true);
    const m = measureBackWays(ROUTE, [STEPS]);
    expect(comfortAvoidPolygons(m.lines, [at(0, 0), STOP, at(1000, 0)], m.strictRuns)).not.toBeNull();
  });

  it("asks the router to avoid steps in that one call, only when the old line walks on some, and only when anchored", async () => {
    const answer = { routes: [{ summary: { distance: 1060, duration: 600 }, geometry: encode(AROUND_STEPS), segments: [], way_points: [] }] };
    const req = { waypoints: [at(0, 0), STOP, at(1000, 0)], geometry: ROUTE, level: "balanced" as const, night: false };
    const withSteps = vi.fn().mockResolvedValue(answer);
    const res = await runComfort({ ...req, anchored: true }, { fetchWays: async () => [STEPS], directions: withSteps });
    expect(withSteps).toHaveBeenCalledTimes(1);
    expect(withSteps.mock.calls[0][0].options).toMatchObject({ avoid_features: ["steps"] });
    expect(withSteps.mock.calls[0][0].options?.avoid_polygons).toBeDefined();
    expect(res.candidate).toBeDefined();
    // The paid-shadow path is unchanged: no steps flag, the very same waypoints.
    const shadow = vi.fn().mockResolvedValue(answer);
    await runComfort(req, { fetchWays: async () => [STEPS], directions: shadow });
    expect(shadow.mock.calls[0][0].options).not.toHaveProperty("avoid_features");
    expect(shadow.mock.calls[0][0].coordinates).toHaveLength(3);
    // Alley only: no steps flag.
    const alleyOnly = vi.fn().mockResolvedValue({ routes: [{ summary: { distance: 1043, duration: 600 }, geometry: encode(AROUND), segments: [], way_points: [] }] });
    await runComfort({ ...req, anchored: true }, { fetchWays: async () => [ALLEY], directions: alleyOnly });
    expect(alleyOnly.mock.calls[0][0].options).not.toHaveProperty("avoid_features");
  });

  it("a gain too small for an alley is enough for steps and closed ways", () => {
    expect(enoughGain({ backWayM: 15, strictM: 15 }, { backWayM: 5, strictM: 0 })).toBe(true);
    expect(enoughGain({ backWayM: 15 }, { backWayM: 5 })).toBe(false);
    expect(enoughGain({ backWayM: 15, strictM: 15 }, { backWayM: 20, strictM: 0 })).toBe(false);
  });
});

describe("a short closed stretch (C5)", () => {
  const CLOSED: BackWay = { path: [at(300, 0), at(320, 0)], private: true };
  it("is measured and worth a compare, where a short open driveway is not", () => {
    const closed = measureBackWays(ROUTE, [CLOSED]);
    expect(closed.strictM).toBeGreaterThan(0);
    expect(worthComparing(closed.backWayM, closed.routeM, false, closed.strictM)).toBe(true);
    const open = measureBackWays(ROUTE, [{ path: CLOSED.path }]);
    expect(open.backWayM).toBe(0);
  });
  it("is steered around with a strip as short as the stretch", () => {
    const m = measureBackWays(ROUTE, [CLOSED]);
    expect(comfortAvoidPolygons(m.lines, [at(0, 0), STOP, at(1000, 0)], m.strictRuns)).not.toBeNull();
  });
  it("makes the one router call in runComfort for a 20 m private way", async () => {
    const directions = vi.fn().mockResolvedValue({ routes: [{ summary: { distance: 1030, duration: 600 }, geometry: encode([at(0, 0), at(285, 0), at(290, 25), at(335, 25), at(340, 0), at(500, 0), at(1000, 0)]), segments: [], way_points: [] }] });
    const res = await runComfort({ waypoints: [at(0, 0), STOP, at(1000, 0)], geometry: ROUTE, level: "balanced", night: false }, { fetchWays: async () => [CLOSED], directions });
    expect(directions).toHaveBeenCalledTimes(1);
    expect(res.candidate).toBeDefined();
  });
});
