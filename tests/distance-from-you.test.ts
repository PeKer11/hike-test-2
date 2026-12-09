import { describe, expect, it } from "vitest";

import { distanceFromYouLine } from "@/lib/geo/distance-from-you";
import { clearUserPosition, getUserPosition, publishUserPosition } from "@/lib/geo/user-position";

describe("distanceFromYouLine", () => {
  it("says metres rounded to 10 under a kilometre (he and en)", () => {
    expect(distanceFromYouLine(447, "km", "he")).toBe("450 מ׳ ממך");
    expect(distanceFromYouLine(447, "km", "en")).toBe("450 m from you");
    expect(distanceFromYouLine(333, "km", "en")).toBe("330 m from you");
    expect(distanceFromYouLine(4, "km", "en")).toBe("0 m from you");
  });
  it("says kilometres with one decimal from a kilometre up", () => {
    expect(distanceFromYouLine(1234, "km", "he")).toBe("1.2 ק״מ ממך");
    expect(distanceFromYouLine(1234, "km", "en")).toBe("1.2 km from you");
    expect(distanceFromYouLine(12980, "km", "en")).toBe("13.0 km from you");
  });
  it("never prints 1000 m: 996 m rounds up into kilometres", () => {
    expect(distanceFromYouLine(996, "km", "en")).toBe("1.0 km from you");
    expect(distanceFromYouLine(994, "km", "en")).toBe("990 m from you");
  });
  it("says miles with one decimal, at any distance", () => {
    expect(distanceFromYouLine(1287, "miles", "en")).toBe("0.8 mi from you");
    expect(distanceFromYouLine(1287, "miles", "he")).toBe("0.8 מייל ממך");
    expect(distanceFromYouLine(450, "miles", "en")).toBe("0.3 mi from you");
    expect(distanceFromYouLine(16093, "miles", "en")).toBe("10.0 mi from you");
  });
  it("says nothing for a distance that is not a number", () => {
    expect(distanceFromYouLine(Number.NaN, "km", "en")).toBeNull();
    expect(distanceFromYouLine(-5, "km", "en")).toBeNull();
    expect(distanceFromYouLine(Number.POSITIVE_INFINITY, "km", "en")).toBeNull();
  });
});

describe("user position store", () => {
  it("holds the position the app already has, and nothing until it has one", () => {
    clearUserPosition();
    expect(getUserPosition()).toBeNull();
    publishUserPosition({ lat: 32.08, lng: 34.77 });
    expect(getUserPosition()).toEqual({ lat: 32.08, lng: 34.77 });
    clearUserPosition();
    expect(getUserPosition()).toBeNull();
  });
});
