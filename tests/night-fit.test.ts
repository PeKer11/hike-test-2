import { describe, expect, it } from "vitest";

import { arrivalMinutes, darkDrops, isClosedNow, placeNightFit } from "@/lib/walk/night-fit";

describe("placeNightFit", () => {
  it("parks, nature, viewpoints, beaches, trails and hidden corners are day-only", () => {
    expect(placeNightFit({ category: "park", tags: {} })).toBe("day");
    expect(placeNightFit({ category: "nature", tags: {} })).toBe("day");
    expect(placeNightFit({ category: "viewpoint", tags: {} })).toBe("day");
    expect(placeNightFit({ category: "other", tags: { natural: "beach" } })).toBe("day");
    expect(placeNightFit({ category: "other", tags: { highway: "path" } })).toBe("day");
    expect(placeNightFit({ category: "other", tags: { route: "hiking" } })).toBe("day");
    expect(placeNightFit({ category: "other", tags: { hidden: "yes" } })).toBe("day");
    expect(placeNightFit({ category: "other", tags: {} }, true)).toBe("day");
  });
  it("food, shopping, entertainment, landmarks and the rest are fine at night", () => {
    for (const category of ["food", "shopping", "entertainment", "landmark", "museum", "religious", "other"] as const) {
      expect(placeNightFit({ category, tags: {} })).toBe("night-ok");
    }
  });
  it("a lit park and a promenade are fine at night", () => {
    expect(placeNightFit({ category: "park", tags: { lit: "yes" } })).toBe("night-ok");
    expect(placeNightFit({ category: "park", tags: {}, name: "Sea promenade" })).toBe("night-ok");
  });
  it("a place known to be closed is closed; one with no info is not", () => {
    expect(isClosedNow({ tags: { open_now: "no" } })).toBe(true);
    expect(isClosedNow({ tags: { openNow: "false" } })).toBe(true);
    expect(isClosedNow({ tags: {} })).toBe(false);
    expect(isClosedNow({ tags: { open_now: "yes" } })).toBe(false);
  });
});

describe("darkDrops", () => {
  const SUNSET = 30 * 60_000;
  const s = (id: string, dayOnly: boolean, arriveMin: number | null, pinned = false) => ({ id, dayOnly, arriveMin, pinned });
  it("takes the day-only stops reached after sunset, and several at once", () => {
    expect(darkDrops([s("a", true, 40), s("b", false, 50), s("c", true, 60), s("d", true, 10)], 0, SUNSET)).toEqual(["a", "c"]);
  });
  it("never a pinned stop, never when sunset or the arrival is unknown, never a lone stop", () => {
    expect(darkDrops([s("a", true, 40, true), s("b", false, 50)], 0, SUNSET)).toEqual([]);
    expect(darkDrops([s("a", true, 40), s("b", false, 50)], 0, null)).toEqual([]);
    expect(darkDrops([s("a", true, null), s("b", false, 50)], 0, SUNSET)).toEqual([]);
    expect(darkDrops([s("a", true, 40)], 0, SUNSET)).toEqual([]);
  });
  it("when every stop would go, the first stays", () => {
    expect(darkDrops([s("a", true, 40), s("b", true, 50), s("c", true, 60)], 0, SUNSET)).toEqual(["b", "c"]);
  });
  it("a pinned stop counts as a kept one", () => {
    expect(darkDrops([s("a", true, 40), s("b", true, 50, true)], 0, SUNSET)).toEqual(["a"]);
  });
});

describe("arrivalMinutes", () => {
  it("uses the measured metres at the pace, plus the visits before", () => {
    const stops = [
      { id: "a", coordinates: { lat: 0, lng: 0 }, avgVisitMinutes: 10 },
      { id: "b", coordinates: { lat: 0, lng: 0.01 }, avgVisitMinutes: 5 },
    ];
    const out = arrivalMinutes(stops, { a: 500, b: 1500 }, { lat: 0, lng: 0 }, 12);
    expect(out.a).toBeCloseTo(6);
    expect(out.b).toBeCloseTo(18 + 10);
  });
  it("estimates a stop with no measure from the straight line", () => {
    const out = arrivalMinutes([{ id: "a", coordinates: { lat: 0, lng: 0.009 }, avgVisitMinutes: 10 }], {}, { lat: 0, lng: 0 }, 12);
    expect(out.a).toBeGreaterThan(12);
  });
});
