import { describe, expect, it } from "vitest";
import type { Attraction, Coordinates, WalkPlan } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { insertIndexFor, locateOnLine, spliceLine, spliceStopIntoWalk, type ViaRouter } from "@/lib/walk/add-stop-splice";

const LAT = 32;
const M_LNG = 1 / (111_320 * Math.cos((LAT * Math.PI) / 180));
const M_LAT = 1 / 110_574;
const at = (eastM: number, northM = 0): Coordinates => ({ lat: LAT + northM * M_LAT, lng: 34.8 + eastM * M_LNG });
const stop = (id: string, eastM: number, extra: Partial<Attraction> = {}): Attraction => ({
  id,
  name: id,
  coordinates: at(eastM),
  category: "other",
  avgVisitMinutes: 10,
  tags: {},
  ...extra,
});
const path = (...pts: Coordinates[]) => pts.reduce((sum, p, i) => (i === 0 ? 0 : sum + haversineDistance(pts[i - 1], p)), 0);

/** A 2 km straight line east, a stop at 500 m and one at 1500 m. */
function basePlan(): WalkPlan {
  const geometry = Array.from({ length: 41 }, (_, i) => at(i * 50));
  const a = stop("a", 500);
  const b = stop("b", 1500);
  const origin = { name: "origin" as const, coordinates: at(0) };
  return {
    orderedAttractions: [a, b],
    segments: [
      { from: origin, to: a, distanceMeters: 500, walkingMinutes: 7.5 },
      { from: a, to: b, distanceMeters: 1000, walkingMinutes: 15 },
    ],
    totalDistanceMeters: 2000,
    totalMinutes: 30 + 20,
    feasible: true,
    droppedAttractions: [],
    geometry,
  };
}

/** A router that goes straight from -> via -> to. */
const straight: ViaRouter = async (from, via, to) => ({ geometry: [from, via, to], distanceM: path(from, via, to) });

describe("locateOnLine / spliceLine / insertIndexFor", () => {
  it("finds the closest spot and how far off it is", () => {
    const here = locateOnLine(basePlan().geometry!, at(1000, 80));
    expect(Math.abs(here.pos - 1000)).toBeLessThan(5);
    expect(Math.abs(here.distM - 80)).toBeLessThan(2);
  });
  it("replaces only the stretch between two positions", () => {
    const line = basePlan().geometry!;
    const out = spliceLine(line, 480, 620, [at(480), at(550, 50), at(620)]);
    expect(out[0]).toEqual(line[0]);
    expect(out[out.length - 1]).toEqual(line[line.length - 1]);
    expect(out).toContainEqual(at(550, 50));
    expect(out.length).toBeLessThan(line.length + 3);
  });
  it("puts the stop between the stops it falls between, and keeps a finish last", () => {
    const stops = [stop("a", 500), stop("b", 1500)];
    expect(insertIndexFor(stops, [500, 1500], 1000)).toBe(1);
    expect(insertIndexFor(stops, [500, 1500], 100)).toBe(0);
    expect(insertIndexFor(stops, [500, 1500], 1900)).toBe(2);
    const withFinish = [stop("a", 500), stop("end", 1500, { tags: { destination: "1" } })];
    expect(insertIndexFor(withFinish, [500, 1500], 1900)).toBe(1);
  });
});

describe("spliceStopIntoWalk", () => {
  const place = stop("p", 1000, { coordinates: at(1000, 100) });

  it("keeps the line's ends, goes through the place and orders the stop by where it falls", async () => {
    const plan = basePlan();
    const out = await spliceStopIntoWalk(plan, place, 15, straight);
    expect(out).not.toBeNull();
    expect(out!.plan.orderedAttractions.map((s) => s.id)).toEqual(["a", "p", "b"]);
    expect(out!.geometry[0]).toEqual(plan.geometry![0]);
    expect(out!.geometry[out!.geometry.length - 1]).toEqual(plan.geometry![40]);
    expect(out!.geometry).toContainEqual(place.coordinates);
    // The far stretches are the same points as before.
    expect(out!.geometry).toContainEqual(at(100));
    expect(out!.geometry).toContainEqual(at(1900));
  });

  it("recomputes legs, km and minutes (walking at the pace plus the visit)", async () => {
    const plan = basePlan();
    const out = (await spliceStopIntoWalk(plan, place, 15, straight))!;
    expect(out.plan.segments).toHaveLength(3);
    expect(out.plan.segments[1].to.id).toBe("p");
    expect((out.plan.segments[2].from as Attraction).id).toBe("p");
    expect(out.plan.totalDistanceMeters).toBeGreaterThan(plan.totalDistanceMeters);
    const extraKm = (out.plan.totalDistanceMeters - plan.totalDistanceMeters) / 1000;
    expect(out.plan.totalMinutes).toBeCloseTo(plan.totalMinutes + extraKm * 15 + 10, 5);
  });

  it("prefers the splice that repeats less street", async () => {
    // The tight patch goes out and back on the same street; the wide one makes a clean loop.
    const calls: number[] = [];
    const router: ViaRouter = async (from, via, to) => {
      calls.push(haversineDistance(from, to));
      const tight = haversineDistance(from, to) < 300;
      const geometry = tight ? [from, via, from, to] : [from, at(900, 100), via, at(1100, 100), to];
      return { geometry, distanceM: path(...geometry) };
    };
    const out = (await spliceStopIntoWalk(basePlan(), place, 15, router))!;
    expect(calls).toHaveLength(2);
    expect(out.geometry).toContainEqual(at(900, 100));
  });

  it("returns null when the place is far from the line, the router fails, or there is no line", async () => {
    const plan = basePlan();
    expect(await spliceStopIntoWalk(plan, stop("far", 1000, { coordinates: at(1000, 700) }), 15, straight)).toBeNull();
    expect(await spliceStopIntoWalk(plan, place, 15, async () => null)).toBeNull();
    expect(await spliceStopIntoWalk({ ...plan, geometry: [] }, place, 15, straight)).toBeNull();
    expect(await spliceStopIntoWalk({ ...plan, orderedAttractions: [], segments: [] }, place, 15, straight)).toBeNull();
  });
});
