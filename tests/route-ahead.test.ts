import { describe, expect, it } from "vitest";

import { aheadBounds, zoomToShow } from "@/lib/map/route-ahead";
import { haversineDistance } from "@/lib/utils/geo";

// A straight line north: 0.001 deg of latitude is about 111 m.
const line = [0, 0.001, 0.002, 0.003, 0.004].map((lat) => ({ lat: 32 + lat, lng: 34.78 }));

describe("aheadBounds", () => {
  it("is null without a line", () => {
    expect(aheadBounds(undefined, line[0])).toBeNull();
    expect(aheadBounds([line[0]], line[0])).toBeNull();
  });

  it("covers the walker and about 150 m ahead, no more", () => {
    const b = aheadBounds(line, line[0])!;
    expect(b.south).toBeCloseTo(32, 6);
    const reach = haversineDistance({ lat: b.south, lng: 34.78 }, { lat: b.north, lng: 34.78 });
    expect(reach).toBeGreaterThan(149);
    expect(reach).toBeLessThan(151);
  });

  it("starts from where the walker is on the line, not from the start of it", () => {
    const b = aheadBounds(line, { lat: 32.0021, lng: 34.78 })!;
    expect(b.south).toBeCloseTo(32.0021, 6);
    expect(b.north).toBeGreaterThan(32.0021 + 0.0013);
    expect(b.north).toBeLessThan(32.0021 + 0.0015);
  });

  it("takes what is left when the route ends sooner", () => {
    const b = aheadBounds(line, { lat: 32.0035, lng: 34.78 })!;
    expect(b.north).toBeCloseTo(32.004, 6);
  });

  it("keeps a walker standing beside the line inside the box", () => {
    const b = aheadBounds(line, { lat: 32.002, lng: 34.7805 })!;
    expect(b.east).toBeCloseTo(34.7805, 6);
    expect(b.west).toBeCloseTo(34.78, 6);
  });
});

describe("zoomToShow", () => {
  const centre = { lat: 12.9, lng: 77.6 };
  // A box 150 m north of the walker, a little wide.
  const box = { north: centre.lat + 150 / 111_320, south: centre.lat, east: centre.lng + 40 / (111_320 * Math.cos((12.9 * Math.PI) / 180)), west: centre.lng - 40 / (111_320 * Math.cos((12.9 * Math.PI) / 180)) };
  // At zoom 17, 12.9 deg: about 0.93 m per pixel, so 150 m is about 161 px.
  it("keeps the preferred zoom when the box already fits", () => {
    expect(zoomToShow(box, centre, 17, { x: 185, y: 170 })).toBe(17);
  });
  it("steps down to the zoom where it fits, and never above preferred", () => {
    const z = zoomToShow(box, centre, 17, { x: 185, y: 100 });
    expect(z).toBe(16);
    expect(zoomToShow(box, centre, 17, { x: 185, y: 60 })).toBe(15);
    expect(zoomToShow(box, centre, 15, { x: 185, y: 170 })).toBe(15);
  });
  it("clamps at min", () => {
    expect(zoomToShow(box, centre, 17, { x: 20, y: 20 })).toBe(15);
    expect(zoomToShow(box, centre, 17, { x: 20, y: 20 }, 16)).toBe(16);
  });
  it("a fractional preferred drops to a whole zoom first", () => {
    expect(zoomToShow(box, centre, 17.4, { x: 185, y: 190 })).toBe(17.4);
    expect(zoomToShow(box, centre, 17.4, { x: 185, y: 165 })).toBe(17);
    expect(zoomToShow(box, centre, 17.4, { x: 185, y: 100 })).toBe(16);
  });
});
