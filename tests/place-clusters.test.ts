import { describe, expect, it } from "vitest";

import { clusterPlaces, labelledKeys, metresPerPixel, pickPlaces, shortName, type PlaceLike } from "@/lib/map/place-clusters";

const at = (key: string, dLat: number, offRouteM?: number): PlaceLike => ({ key, lat: 32 + dLat, lng: 34.8, offRouteM });

describe("metresPerPixel", () => {
  it("matches the Web-Mercator figure and halves per zoom", () => {
    expect(metresPerPixel(0, 0)).toBeCloseTo(156543.03, 1);
    expect(metresPerPixel(32, 17)).toBeCloseTo(metresPerPixel(32, 16) / 2, 6);
    expect(metresPerPixel(32, 17)).toBeCloseTo(0.99, 1);
  });
});

describe("pickPlaces", () => {
  it("takes route places nearest the route first, then the rest by distance from the centre, at most 12", () => {
    const items = [at("far", 0.05), at("near", 0.001), at("r2", 0.002, 80), at("r1", 0.003, 10)];
    expect(pickPlaces(items, { lat: 32, lng: 34.8 }).map((i) => i.key)).toEqual(["r1", "r2", "near", "far"]);
    const many = Array.from({ length: 30 }, (_, n) => at(`p${n}`, n * 0.001));
    expect(pickPlaces(many, { lat: 32, lng: 34.8 })).toHaveLength(12);
  });
});

describe("clusterPlaces", () => {
  it("merges pins under 32 screen px apart into one bubble with all its places", () => {
    // 0.0001 deg is about 11 m: 11 px at zoom 17 (0.84 m/px), well under 32 px; 0.001 deg is 130 px.
    const bubbles = clusterPlaces([at("a", 0), at("b", 0.0001), at("c", 0.0002), at("d", 0.001)], 17);
    expect(bubbles.map((b) => b.items.length)).toEqual([3, 1]);
    expect(bubbles[0].lat).toBeCloseTo(32.0001, 5);
  });

  it("the same pins separate once zoomed in far enough", () => {
    const items = [at("a", 0), at("b", 0.0001)];
    expect(clusterPlaces(items, 15)).toHaveLength(1);
    expect(clusterPlaces(items, 19)).toHaveLength(2);
  });

  it("keeps every place: none is dropped by merging", () => {
    const items = Array.from({ length: 12 }, (_, n) => at(`p${n}`, n * 0.00005));
    expect(clusterPlaces(items, 16).flatMap((b) => b.items)).toHaveLength(12);
  });
});

describe("labelledKeys", () => {
  const items = Array.from({ length: 8 }, (_, n) => at(`r${n}`, n * 0.01, n * 10)).concat([at("free", 0.5)]);
  it("names only the 5 route places nearest the route", () => {
    expect([...labelledKeys(items, 17)]).toEqual(["r0", "r1", "r2", "r3", "r4"]);
  });
  it("names nothing below zoom 17", () => {
    expect(labelledKeys(items, 16).size).toBe(0);
  });
});

describe("shortName", () => {
  it("truncates to about 16 characters", () => {
    expect(shortName("Short")).toBe("Short");
    expect(shortName("The Very Long Name Of A Place")).toHaveLength(16);
    expect(shortName("The Very Long Name Of A Place").endsWith("…")).toBe(true);
  });
});
