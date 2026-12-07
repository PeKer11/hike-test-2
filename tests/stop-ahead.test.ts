import { describe, expect, it } from "vitest";

import type { Attraction } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { stopsAhead } from "@/lib/walk/stop-ahead";

// A rectangular loop of about 1 km: east along the south side, north, west, back south. Start = end.
const lat0 = 32.5;
const lng0 = 34.9;
const dLat = 0.0045; // ~500 m
const dLng = 0.0053; // ~500 m
const pt = (a: number, b: number) => ({ lat: lat0 + a * dLat, lng: lng0 + b * dLng });
const corners = [pt(0, 0), pt(0, 1), pt(1, 1), pt(1, 0), pt(0, 0)];
// Points every ~10 m, as a routed line has, so the search window is a real stretch of the loop.
const loop = corners.slice(0, -1).flatMap((c, i) =>
  Array.from({ length: 50 }, (_, k) => ({
    lat: c.lat + ((corners[i + 1].lat - c.lat) * k) / 50,
    lng: c.lng + ((corners[i + 1].lng - c.lng) * k) / 50,
  })),
).concat([pt(0, 0)]);
const stop = (id: string, c: { lat: number; lng: number }) => ({ id, coordinates: c }) as unknown as Attraction;

describe("stopsAhead", () => {
  it("measures a loop from the walker's own leg, not the nearer last leg", () => {
    // Walker at the start of the loop; stop 1 is on the east side (~750 m ahead), stop 2 on the west side (~1750 m ahead).
    const a = stop("a", pt(0.5, 1));
    const b = stop("b", pt(0.5, 0));
    const r = stopsAhead(loop, pt(0, 0), [a, b], null);
    expect(r.meters.a).toBeGreaterThan(700);
    expect(r.meters.a).toBeLessThan(800);
    expect(r.meters.b).toBeGreaterThan(1650);
    expect((r.meters.b as number) > (r.meters.a as number)).toBe(true);
  });

  it("keeps the match on the start leg when the last leg is nearer", () => {
    // Walker 20 m north of the start corner... matched leg is the one it was on.
    const a = stop("a", pt(0.5, 1));
    const first = stopsAhead(loop, pt(0, 0.05), [a], null);
    const second = stopsAhead(loop, { lat: pt(0, 0).lat + 0.0002, lng: pt(0, 0).lng + 0.00001 }, [a], first.segmentIndex);
    expect(second.segmentIndex).toBeLessThan(10);
    expect(second.meters.a).toBeGreaterThan(700);
  });

  it("adds the distance from the walker to the line", () => {
    const a = stop("a", pt(0, 1));
    const on = stopsAhead(loop, pt(0, 0.25), [a], null).meters.a as number;
    const near = { lat: pt(0, 0.25).lat + 0.0002, lng: pt(0, 0.25).lng }; // ~22 m north of the line
    const off = stopsAhead(loop, near, [a], null).meters.a as number;
    expect(off).toBeGreaterThan(on + 15);
  });

  it("shows no number when the walker is off the route", () => {
    const far = { lat: pt(0, 0.5).lat - 0.0063, lng: pt(0, 0.5).lng }; // ~700 m south of the line, beside the stop
    const a = stop("a", pt(0, 0.5));
    expect(haversineDistance(far, a.coordinates)).toBeGreaterThan(600);
    expect(stopsAhead(loop, far, [a], null).meters.a).toBeNull();
  });

  it("shows no number for a stop already behind the walker", () => {
    const a = stop("a", pt(0, 0.5));
    expect(stopsAhead(loop, pt(0.5, 1), [a], null).meters.a).toBeNull();
  });
});
