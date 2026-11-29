import { describe, expect, it } from "vitest";

import type { Attraction, Coordinates } from "@/lib/types";
import { DEFAULT_WALK_SETTINGS } from "@/lib/types/walk-settings";
import { buildShortenRebuildRequest, pickShortenStop, type PaceRebuildState, type RebuildInput } from "@/lib/walk/planner-actions";

const HERE: Coordinates = { lat: 32.08, lng: 34.78 };
const END: Coordinates = { lat: 32.08, lng: 34.78 };
const north = (m: number, east = 0): Coordinates => ({ lat: 32.08 + m / 111_320, lng: 34.78 + east / 94_300 });
const stop = (id: string, category: Attraction["category"], at: Coordinates, visit = 10): Attraction => ({
  id,
  name: id,
  category,
  coordinates: at,
  avgVisitMinutes: visit,
  score: 1,
  tags: {},
});

describe("pickShortenStop", () => {
  it("two gardens ahead: the later garden goes, even when another stop is a bigger detour", () => {
    const g1 = stop("garden-1", "park", north(300));
    const far = stop("museum", "museum", north(900, 600));
    const g2 = stop("garden-2", "park", north(500));
    expect(pickShortenStop([g1, far, g2], HERE, END, [], 12)).toEqual({ kind: "drop", stop: g2 });
  });

  it("different kinds: the stop whose removal saves the most walking goes", () => {
    const near = stop("food", "food", north(200));
    const far = stop("viewpoint", "viewpoint", north(200, 900));
    expect(pickShortenStop([near, far], HERE, END, [], 12)?.stop.id).toBe("viewpoint");
  });

  it("prefers an unpinned stop; drops a pinned one only when every stop is pinned", () => {
    const a = stop("a", "food", north(200));
    const b = stop("b", "museum", north(200, 900));
    expect(pickShortenStop([a, b], HERE, END, ["b"], 12)?.stop.id).toBe("a");
    expect(pickShortenStop([a, b], HERE, END, ["a", "b"], 12)?.stop.id).toBe("b");
  });

  it("one stop left: swap it for a nearer place with a smaller budget, never refuse", () => {
    const g = stop("garden", "park", north(750), 15);
    const pick = pickShortenStop([g], HERE, END, [], 12);
    expect(pick?.kind).toBe("replace");
    // 1.5 km round trip at 12 min/km + 15 min visit = 33 min; 60% of that.
    expect(pick && pick.kind === "replace" ? pick.targetMinutes : 0).toBe(20);
  });

  it("nothing ahead: nothing to do", () => {
    expect(pickShortenStop([], HERE, END, [], 12)).toBeNull();
  });
});

describe("buildShortenRebuildRequest", () => {
  interface Input extends RebuildInput {
    radiusMeters: number;
  }
  const g1 = stop("garden-1", "park", north(300));
  const g2 = stop("garden-2", "park", north(500));
  const base: PaceRebuildState<Input> = {
    originalInput: { origin: END, availableMinutes: 90, walkingPaceMinPerKm: 12, radiusMeters: 1500 },
    walkStartTime: 0,
    now: 10 * 60_000,
    currentPosition: HERE,
    settings: DEFAULT_WALK_SETTINGS,
    currentAttractions: [g1, g2],
    pinnedIds: ["garden-2"],
    sizingPaceMinPerKm: 20,
  };

  it("a drop keeps the other stops, unpins the dropped one and sizes at the walker's pace", () => {
    const { input, options } = buildShortenRebuildRequest(base, { kind: "drop", stop: g2 });
    expect(options.keepAttractions?.map((a) => a.id)).toEqual(["garden-1"]);
    expect(options.pinnedIds).toEqual([]);
    expect(options.fillRemainingTime).toBe(false);
    expect(input.walkingPaceMinPerKm).toBe(20);
  });

  it("a swap sends no stops (discovery) inside the smaller budget", () => {
    const { input, options } = buildShortenRebuildRequest({ ...base, currentAttractions: [g2] }, { kind: "replace", stop: g2, targetMinutes: 20 });
    expect(options.keepAttractions).toEqual([]);
    expect(input.availableMinutes).toBe(20);
    expect(options.pinnedIds).toEqual([]);
  });
});
