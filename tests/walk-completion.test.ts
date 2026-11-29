import { describe, expect, it } from "vitest";

import { isRealCompletion } from "@/lib/walk/walk-completion";

const base = { elapsedMin: 40, walkedM: 3000, plannedStops: 3, visitedStops: 3, atRouteEnd: true, plannedM: 3500 };

describe("isRealCompletion: confetti only for a walk that was really walked", () => {
  it("is false for Ariel's walk: ended by hand after 2 min, 0.0 km, 1 of 3 stops", () => {
    expect(isRealCompletion({ elapsedMin: 2, walkedM: 0, plannedStops: 3, visitedStops: 1, atRouteEnd: false, plannedM: 2400 })).toBe(false);
  });

  it("is true at the end of the route with every stop seen", () => {
    expect(isRealCompletion(base)).toBe(true);
  });

  it("is true with every stop seen, even short of the route's end", () => {
    expect(isRealCompletion({ ...base, atRouteEnd: false })).toBe(true);
  });

  it("is true when most of the planned distance was walked, even with stops skipped", () => {
    expect(isRealCompletion({ ...base, visitedStops: 1, atRouteEnd: false, walkedM: 2900 })).toBe(true);
  });

  it("is false with stops left and most of the route unwalked", () => {
    expect(isRealCompletion({ ...base, visitedStops: 1, atRouteEnd: false, walkedM: 1000 })).toBe(false);
  });

  it("is false under 5 minutes or 300 m, whatever else is true", () => {
    expect(isRealCompletion({ ...base, elapsedMin: 4 })).toBe(false);
    expect(isRealCompletion({ ...base, walkedM: 250, plannedM: 250 })).toBe(false);
  });
});
