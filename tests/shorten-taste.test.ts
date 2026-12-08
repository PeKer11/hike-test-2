import { describe, expect, it } from "vitest";

import type { Attraction, Coordinates } from "@/lib/types";
import { pickShortenStop } from "@/lib/walk/planner-actions";
import { chooseShortenStop } from "@/lib/walk/shorten-choice";

const HERE: Coordinates = { lat: 32.08, lng: 34.78 };
const north = (m: number, east = 0): Coordinates => ({ lat: 32.08 + m / 111_320, lng: 34.78 + east / 94_300 });
const stop = (id: string, category: Attraction["category"], at: Coordinates, visit = 10, tags: Record<string, string> = {}): Attraction => ({
  id,
  name: id,
  category,
  coordinates: at,
  avgVisitMinutes: visit,
  score: 1,
  tags,
});

describe("pickShortenStop by what the walker likes", () => {
  it("(a) drops a day-only stop reached after sunset before a costlier stop", () => {
    const cafe = stop("cafe", "food", north(900, 600));
    const park = stop("park", "park", north(300));
    const museum = stop("museum", "museum", north(500, 100));
    // With no taste the costliest detour (the cafe) goes.
    expect(pickShortenStop([cafe, park, museum], HERE, HERE, [], 12)?.stop.id).toBe("cafe");
    const taste = { nowMs: 0, sunsetMs: 30 * 60_000, arriveMinById: { cafe: 10, park: 45, museum: 20 } };
    expect(pickShortenStop([cafe, park, museum], HERE, HERE, [], 12, taste)?.stop.id).toBe("park");
  });

  it("a day-only stop reached before sunset is not dropped for that reason", () => {
    const cafe = stop("cafe", "food", north(900, 600));
    const park = stop("park", "park", north(300));
    const taste = { nowMs: 0, sunsetMs: 30 * 60_000, arriveMinById: { cafe: 40, park: 10 } };
    expect(pickShortenStop([cafe, park], HERE, HERE, [], 12, taste)?.stop.id).toBe("cafe");
  });

  it("(b) a repeated kind still comes before taste", () => {
    const g1 = stop("g1", "park", north(300));
    const shop = stop("shop", "shopping", north(2000, 900));
    const g2 = stop("g2", "park", north(400));
    expect(pickShortenStop([g1, shop, g2], HERE, HERE, [], 12, { preferred: ["museum"] })?.stop.id).toBe("g2");
  });

  it("(c) drops a kind the walker does not like, not the costliest stop", () => {
    const food = stop("food", "food", north(1500, 900));
    const museum = stop("museum", "museum", north(400, 100));
    const shop = stop("shop", "shopping", north(300));
    expect(pickShortenStop([food, museum, shop], HERE, HERE, [], 12)?.stop.id).toBe("food");
    expect(pickShortenStop([food, museum, shop], HERE, HERE, [], 12, { preferred: ["museum", "food"] })?.stop.id).toBe("shop");
    expect(pickShortenStop([food, museum, shop], HERE, HERE, [], 12, { preferred: ["museum", "food"], disliked: ["shopping"] })?.stop.id).toBe("shop");
  });

  it("keeps the stop of the top liked kind while another can go", () => {
    const museum = stop("museum", "museum", north(1500, 900));
    const food = stop("food", "food", north(300));
    expect(pickShortenStop([museum, food], HERE, HERE, [], 12)?.stop.id).toBe("museum");
    expect(pickShortenStop([museum, food], HERE, HERE, [], 12, { preferred: ["museum", "food"] })?.stop.id).toBe("food");
  });

  it("never drops a pinned stop while an unpinned one is left", () => {
    const cafe = stop("cafe", "food", north(900, 600));
    const park = stop("park", "park", north(300));
    const taste = { nowMs: 0, sunsetMs: 30 * 60_000, arriveMinById: { cafe: 10, park: 45 } };
    expect(pickShortenStop([cafe, park], HERE, HERE, ["park"], 12, taste)?.stop.id).toBe("cafe");
  });
});

describe("chooseShortenStop for the companion question", () => {
  const c = (id: string, category: Attraction["category"], savedM: number, over = {}) => ({ id, category, savedM, ...over });
  it("takes nothing when every stop is pinned", () => {
    expect(chooseShortenStop([c("a", "food", 1, { pinned: true }), c("b", "park", 2, { pinned: true })])).toBeNull();
  });
  it("with nothing known it is the costliest", () => {
    expect(chooseShortenStop([c("a", "food", 1), c("b", "park", 5)])).toBe("b");
  });
});
