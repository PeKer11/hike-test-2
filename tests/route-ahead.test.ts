import { describe, expect, it } from "vitest";

import { aheadBounds } from "@/lib/map/route-ahead";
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
