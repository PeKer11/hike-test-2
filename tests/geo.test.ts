import { describe, expect, it } from "vitest";
import {
  haversineDistance,
  toOrsCoord,
  fromOrsCoord,
  formatDistance,
  formatShortDistance,
  paceUnitLabel,
  convertPace,
} from "@/lib/utils/geo";

describe("haversineDistance", () => {
  it("returns 0 for identical points", () => {
    const point = { lat: 47.3769, lng: 8.5417 };
    expect(haversineDistance(point, point)).toBe(0);
  });

  it("calculates distance between Zurich and Bern (~95 km)", () => {
    const zurich = { lat: 47.3769, lng: 8.5417 };
    const bern = { lat: 46.948, lng: 7.4474 };
    const distance = haversineDistance(zurich, bern);
    expect(distance).toBeGreaterThan(90000);
    expect(distance).toBeLessThan(100000);
  });

  it("returns same distance regardless of direction", () => {
    const a = { lat: 40.7128, lng: -74.006 };
    const b = { lat: 51.5074, lng: -0.1278 };
    expect(haversineDistance(a, b)).toBeCloseTo(haversineDistance(b, a), 5);
  });
});

describe("toOrsCoord", () => {
  it("converts { lat, lng } to [lng, lat]", () => {
    const coord = { lat: 47.3769, lng: 8.5417 };
    expect(toOrsCoord(coord)).toEqual([8.5417, 47.3769]);
  });
});

describe("fromOrsCoord", () => {
  it("converts [lng, lat] to { lat, lng }", () => {
    expect(fromOrsCoord([8.5417, 47.3769])).toEqual({
      lat: 47.3769,
      lng: 8.5417,
    });
  });

  it("round-trips with toOrsCoord", () => {
    const original = { lat: 51.5074, lng: -0.1278 };
    expect(fromOrsCoord(toOrsCoord(original))).toEqual(original);
  });
});

describe("formatDistance", () => {
  it("formats meters for short distances", () => {
    expect(formatDistance(450)).toBe("450 m");
  });

  it("formats kilometers for long distances", () => {
    expect(formatDistance(2500)).toBe("2.5 km");
  });

  it("rounds meters to whole numbers", () => {
    expect(formatDistance(123.7)).toBe("124 m");
  });

  it("shows one decimal for km", () => {
    expect(formatDistance(15340)).toBe("15.3 km");
  });
});

describe("formatDistance in miles", () => {
  it("keeps the km strings when units is km", () => {
    expect(formatDistance(450, "en", "km")).toBe("450 m");
    expect(formatDistance(2500, "he", "km")).toBe("2.5 ק״מ");
  });

  it("shows feet under a tenth of a mile", () => {
    expect(formatDistance(30, "en", "miles")).toBe("100 ft");
    expect(formatDistance(2, "en", "miles")).toBe("10 ft");
    expect(formatDistance(150, "en", "miles")).toBe("500 ft");
    expect(formatDistance(150, "he", "miles")).toBe("500 רגל");
  });

  it("shows miles with one decimal from a tenth of a mile", () => {
    expect(formatDistance(1609.344, "en", "miles")).toBe("1.0 mi");
    expect(formatDistance(2500, "en", "miles")).toBe("1.6 mi");
    expect(formatDistance(2500, "he", "miles")).toBe("1.6 מייל");
  });

  it("converts pace and short distances", () => {
    expect(paceUnitLabel("en", "miles")).toBe("min/mi");
    expect(paceUnitLabel("he", "miles")).toBe("דק׳/מייל");
    expect(paceUnitLabel("he")).toBe("דק׳/ק״מ");
    expect(convertPace(10, "miles")).toBeCloseTo(16.09, 2);
    expect(convertPace(10)).toBe(10);
    expect(formatShortDistance(120, "en")).toBe("120 m");
    expect(formatShortDistance(120, "en", "miles")).toBe("400 ft");
  });
});
