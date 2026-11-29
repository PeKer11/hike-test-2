import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { haversineDistance } from "@/lib/utils/geo";
import type { AvoidPolygons } from "@/lib/walk/clean-route";
import { FALAFEL, GAN_MEIR, START, encodePolyline, ladder, lengthM } from "./helpers/ladder";
import { opsFromText } from "@/lib/walk/chat/constraints";
import { analyzeRoute } from "@/lib/walk/route-quality";

// The server checks the walker's stored learning consent; these tests are about what happens once it is granted.
vi.mock("@/lib/preferences/consent", () => ({ hasLearningConsent: vi.fn(async () => true) }));

import type { Attraction, Coordinates } from "@/lib/types";

const mockFetchAttractions = vi.fn();
const mockGetDirections = vi.fn();
const mockGetMatrix = vi.fn();
const mockGetUser = vi.fn();
const mockGetPreferredCategoryWeights = vi.fn();
const mockGetDownvotedCategories = vi.fn();
const mockGetUpvotedCategories = vi.fn();
const mockGetDownvotedPoiKeys = vi.fn();
const mockGetTrendingCategoryCounts = vi.fn();
const mockRecordWalkSession = vi.fn();
const mockRankAttractions = vi.fn();

vi.mock("@/lib/attractions/overpass-client", () => ({
  fetchAttractions: (...args: unknown[]) => mockFetchAttractions(...args),
}));

vi.mock("@/lib/api/ors-client", () => ({
  getDirections: (...args: unknown[]) => mockGetDirections(...args),
  // The planner falls back to haversine ordering when the matrix is unavailable,
  // which is what these route-level tests measure against.
  getMatrix: (...args: unknown[]) => mockGetMatrix(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mockGetUser } }),
}));

vi.mock("@/lib/preferences/preference-store", () => ({
  getPreferredCategoryWeights: (...args: unknown[]) =>
    mockGetPreferredCategoryWeights(...args),
  getDownvotedCategories: (...args: unknown[]) =>
    mockGetDownvotedCategories(...args),
  getUpvotedCategories: (...args: unknown[]) =>
    mockGetUpvotedCategories(...args),
  getDownvotedPoiKeys: (...args: unknown[]) => mockGetDownvotedPoiKeys(...args),
  getTrendingCategoryCounts: (...args: unknown[]) =>
    mockGetTrendingCategoryCounts(...args),
  recordWalkSession: (...args: unknown[]) => mockRecordWalkSession(...args),
}));

// Real ranking, observed: the route's own output never echoes the categories it
// ranked with, and that merge is the thing under test.
vi.mock("@/lib/attractions/attraction-ranker", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/attractions/attraction-ranker")
    >();
  return {
    ...actual,
    rankAttractions: (
      ...args: Parameters<typeof actual.rankAttractions>
    ) => {
      mockRankAttractions(...args);
      return actual.rankAttractions(...args);
    },
  };
});

import { POST } from "@/app/api/walk-plan/route";

const origin: Coordinates = { lat: 32.08, lng: 34.78 };

function makeAttraction(
  id: string,
  lat: number,
  lng: number,
  avgVisitMinutes: number,
): Attraction {
  return {
    id,
    name: id,
    coordinates: { lat, lng },
    category: "landmark",
    avgVisitMinutes,
    tags: {},
  };
}

function postRequest(body: unknown): Request {
  return new Request("http://localhost/api/walk-plan", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function baseBody(explicitAttractions: Attraction[], availableMinutes = 90) {
  return {
    lat: origin.lat,
    lng: origin.lng,
    availableMinutes,
    walkingPaceMinPerKm: 15,
    explicitAttractions,
  };
}

const SIGNED_IN = { data: { user: { id: "user-1" } } };

function resetMocks(): void {
  mockFetchAttractions.mockReset();
  // The route may fetch more than once now that a thin plan is retried with a
  // wider radius. Tests that care set the first result with `...Once`; this is
  // what every attempt after theirs sees, and "nothing new out there" is what
  // keeps the retry from changing what those tests measure.
  mockFetchAttractions.mockResolvedValue([]);
  mockGetDirections.mockReset();
  mockGetDirections.mockRejectedValue(new Error("no ORS in tests"));
  mockGetMatrix.mockReset();
  mockGetMatrix.mockRejectedValue(new Error("no ORS in tests"));
  mockGetUser.mockReset();
  mockGetUser.mockResolvedValue(SIGNED_IN);
  mockGetPreferredCategoryWeights.mockReset();
  mockGetPreferredCategoryWeights.mockResolvedValue(new Map());
  mockGetDownvotedCategories.mockReset();
  mockGetDownvotedCategories.mockResolvedValue(new Map());
  mockGetUpvotedCategories.mockReset();
  mockGetUpvotedCategories.mockResolvedValue(new Map());
  mockGetDownvotedPoiKeys.mockReset();
  mockGetDownvotedPoiKeys.mockResolvedValue(new Set());
  mockGetTrendingCategoryCounts.mockReset();
  mockGetTrendingCategoryCounts.mockResolvedValue(new Map());
  mockRecordWalkSession.mockReset();
  mockRecordWalkSession.mockResolvedValue(1);
  mockRankAttractions.mockReset();
}

describe("POST /api/walk-plan — explicit attractions + time filling", () => {
  beforeEach(resetMocks);

  it("fills leftover time with discovered attractions", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 30);
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.082, 34.78, 20),
      makeAttraction("osm-2", 32.083, 34.78, 20),
    ]);

    const response = await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true }),
    );
    const plan = await response.json();
    const ids = plan.orderedAttractions.map((a: Attraction) => a.id);

    expect(mockFetchAttractions).toHaveBeenCalledOnce();
    expect(ids).toContain("named");
    expect(ids.length).toBeGreaterThan(1);
    expect(plan.totalMinutes).toBeGreaterThan(48);
  });

  it("keeps every named stop when the combined set exceeds the budget", async () => {
    const north = makeAttraction("north", 32.09, 34.78, 20);
    const south = makeAttraction("south", 32.07, 34.78, 20);
    // `osm-2` sits a long walk past `osm-1` rather than next door to it: the
    // budget pre-filter now costs each candidate from the stop before it, so a
    // second filler 100 m along the same street is genuinely affordable and no
    // longer proves anything about dropping.
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.085, 34.78, 25),
      makeAttraction("osm-2", 32.105, 34.78, 25),
    ]);

    const response = await POST(
      postRequest({
        ...baseBody([north, south]),
        fillRemainingTime: true,
      }),
    );
    const plan = await response.json();
    const ids = plan.orderedAttractions.map((a: Attraction) => a.id);

    expect(ids).toContain("north");
    expect(ids).toContain("south");
    // Filler is droppable, the named stops are not — so the plan can come back
    // over budget rather than losing a place the user asked for by name.
    expect(plan.feasible).toBe(false);
    expect(ids).not.toContain("osm-2");
  });

  it("excludes a discovered POI that sits on top of a named stop", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 30);
    // ~33 m from `named` — the same place under a different OSM id.
    const duplicate = makeAttraction("osm-dup", 32.081, 34.780353, 20);
    mockFetchAttractions.mockResolvedValueOnce([
      duplicate,
      makeAttraction("osm-far", 32.083, 34.78, 20),
    ]);

    const response = await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true }),
    );
    const plan = await response.json();
    const seenIds = [
      ...plan.orderedAttractions.map((a: Attraction) => a.id),
      ...plan.droppedAttractions.map((a: Attraction) => a.id),
    ];

    expect(seenIds).not.toContain("osm-dup");
    expect(seenIds).toContain("named");
  });

  it("does not discover for an auto-replan (no fillRemainingTime flag)", async () => {
    const kept = makeAttraction("kept", 32.081, 34.78, 30);

    const response = await POST(postRequest(baseBody([kept])));
    const plan = await response.json();

    expect(mockFetchAttractions).not.toHaveBeenCalled();
    expect(plan.orderedAttractions.map((a: Attraction) => a.id)).toEqual([
      "kept",
    ]);
  });

  it("skips Overpass when the named stops already use up the budget", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 85);

    const response = await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true }),
    );
    const plan = await response.json();

    expect(mockFetchAttractions).not.toHaveBeenCalled();
    expect(plan.orderedAttractions.map((a: Attraction) => a.id)).toEqual([
      "named",
    ]);
  });

  // The pre-filter re-sorts what is left after every acceptance on the ranker's
  // score, and a named stop has never been through the ranker — it scores 0 and
  // sinks below every discovered candidate. Charging the named stops to the
  // budget up front is what keeps the filler from spending all of it.
  it("only lets filler have the time the named stops leave over", async () => {
    // 70 of the 90 minutes, before any walking.
    const named = makeAttraction("named", 32.081, 34.78, 70);
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.0815, 34.78, 15),
      makeAttraction("osm-2", 32.082, 34.78, 15),
      makeAttraction("osm-3", 32.0825, 34.78, 15),
    ]);

    const response = await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true }),
    );
    const plan = await response.json();
    const filler = plan.orderedAttractions.filter(
      (a: Attraction) => a.id !== "named",
    );

    expect(plan.orderedAttractions.map((a: Attraction) => a.id)).toContain(
      "named",
    );
    // One 15-minute stop fits in what is left; three plainly do not.
    expect(filler).toHaveLength(1);
  });

  it("caps the whole walk at the stop limit, named stops included", async () => {
    const named = Array.from({ length: 6 }, (_, i) =>
      makeAttraction(`named-${i}`, 32.0801 + i * 0.0001, 34.78, 1),
    );
    mockFetchAttractions.mockResolvedValueOnce(
      Array.from({ length: 6 }, (_, i) =>
        makeAttraction(`osm-${i}`, 32.0811 + i * 0.0001, 34.78, 1),
      ),
    );

    const response = await POST(
      postRequest({ ...baseBody(named), fillRemainingTime: true }),
    );
    const plan = await response.json();

    // MAX_WALK_STOPS is 8, and six of them are already spoken for.
    expect(plan.orderedAttractions.length).toBeLessThanOrEqual(8);
    expect(
      plan.orderedAttractions.filter((a: Attraction) =>
        a.id.startsWith("named-"),
      ),
    ).toHaveLength(6);
  });

  it("merges caller pins with the named stops", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 30);
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.082, 34.78, 20),
    ]);

    const response = await POST(
      postRequest({
        ...baseBody([named]),
        fillRemainingTime: true,
        pinnedAttractionIds: ["osm-1"],
      }),
    );
    const plan = await response.json();
    const ids = plan.orderedAttractions.map((a: Attraction) => a.id);

    expect(ids).toContain("named");
    expect(ids).toContain("osm-1");
  });
});

describe("POST /api/walk-plan — saved profile preferences", () => {
  beforeEach(resetMocks);

  function discoveryBody(preferredCategories?: string[]) {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
      ...(preferredCategories ? { preferredCategories } : {}),
    };
  }

  function rankedWith(): string[] | undefined {
    return mockRankAttractions.mock.calls[0]?.[1]?.preferredCategories;
  }

  function weightedWith(): Map<string, number> | undefined {
    return mockRankAttractions.mock.calls[0]?.[1]?.preferredCategoryWeights;
  }

  // No longer a union: today's ticks are a flat boost and the saved tastes are
  // a decayed weight, so merging them into one array would have thrown the
  // weights away. The ranker takes the larger of the two per category.
  it("keeps the request's interests and the saved profile apart", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockResolvedValueOnce(
      new Map([
        ["nature", 4],
        ["museum", 8],
      ]),
    );

    const response = await POST(
      postRequest(discoveryBody(["food", "museum"])),
    );

    expect(response.status).toBe(200);
    expect(mockGetPreferredCategoryWeights).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
    );
    // Neither side replaces the other.
    expect(rankedWith()).toEqual(["food", "museum"]);
    expect(weightedWith()).toEqual(
      new Map([
        ["nature", 4],
        ["museum", 8],
      ]),
    );
  });

  it("uses the saved profile alone when the request ticked no interests", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockResolvedValueOnce(new Map([["park", 4]]));

    await POST(postRequest(discoveryBody()));

    expect(rankedWith()).toBeUndefined();
    expect(weightedWith()).toEqual(new Map([["park", 4]]));
  });

  it("reads no profile and changes nothing for a walker who is not signed in", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody(["food"])));

    expect(response.status).toBe(200);
    expect(mockGetPreferredCategoryWeights).not.toHaveBeenCalled();
    expect(rankedWith()).toEqual(["food"]);
    expect(weightedWith()).toBeUndefined();
  });

  it("falls back to the request's interests when the profile read fails", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockRejectedValueOnce(new Error("supabase down"));

    const response = await POST(postRequest(discoveryBody(["food"])));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(rankedWith()).toEqual(["food"]);
    expect(plan.orderedAttractions).toHaveLength(1);
  });

  it("keeps every named and pinned stop even when exploration fires", async () => {
    // Force the exploration roll: the ranker's default random source is
    // Math.random, and the route deliberately does not expose it to callers.
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const named = makeAttraction("named", 32.081, 34.78, 30);
      mockGetPreferredCategoryWeights.mockResolvedValueOnce(
        new Map([["landmark", 4]]),
      );
      mockFetchAttractions.mockResolvedValueOnce([
        { ...makeAttraction("osm-food", 32.082, 34.78, 20), category: "food" },
      ]);

      const response = await POST(
        postRequest({
          ...baseBody([named]),
          fillRemainingTime: true,
          explore: true,
          pinnedAttractionIds: ["osm-food"],
        }),
      );
      const plan = await response.json();
      const ids = plan.orderedAttractions.map((a: Attraction) => a.id);

      // The route has to actually opt in, or the rest of this test passes for
      // the wrong reason — nothing fired and nothing could have been displaced.
      expect(mockRankAttractions.mock.calls[0]?.[1]?.allowExploration).toBe(
        true,
      );
      expect(
        plan.orderedAttractions.find((a: Attraction) => a.id === "osm-food")
          ?.isExplorationPick,
      ).toBe(true);

      // The off-preference filler leads the discovered ranking, but the named
      // stop is prepended by the route and can never be pushed out by it.
      expect(ids).toContain("named");
      expect(ids).toContain("osm-food");
    } finally {
      random.mockRestore();
    }
  });

  // The session lookup is the first thing in the try block, and it is the part
  // that throws when Supabase is unconfigured. A narrower try that only covered
  // the profile read would 500 every walk plan in that environment.
  it("still plans the walk when the session lookup itself blows up", async () => {
    mockGetUser.mockRejectedValueOnce(new Error("supabase not configured"));
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody(["food"])));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(mockGetPreferredCategoryWeights).not.toHaveBeenCalled();
    expect(rankedWith()).toEqual(["food"]);
    expect(plan.orderedAttractions).toHaveLength(1);
  });

  it("makes no profile round trip when re-timing a walk already in progress", async () => {
    const kept = makeAttraction("kept", 32.081, 34.78, 30);

    await POST(postRequest(baseBody([kept])));

    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockGetPreferredCategoryWeights).not.toHaveBeenCalled();
    expect(mockGetDownvotedCategories).not.toHaveBeenCalled();
    expect(mockGetUpvotedCategories).not.toHaveBeenCalled();
  });
});

describe("POST /api/walk-plan — saved downvotes", () => {
  beforeEach(resetMocks);

  function discoveryBody() {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
    };
  }

  function downvotedWith(): Map<string, number> | undefined {
    return mockRankAttractions.mock.calls[0]?.[1]?.downvotedCategories;
  }

  // The count rides along with the category — it is what the ranker scales its
  // penalty on, so dropping it here would put the flat penalty back.
  it("passes the saved downvotes and their counts into the ranking", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetDownvotedCategories.mockResolvedValueOnce(new Map([["food", 3]]));

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(mockGetDownvotedCategories).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
    );
    expect(downvotedWith()).toEqual(new Map([["food", 3]]));
  });

  it("passes nothing for a walker with no standing downvotes", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    await POST(postRequest(discoveryBody()));

    expect(downvotedWith()).toBeUndefined();
  });

  it("reads no downvotes for a walker who is not signed in", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(mockGetDownvotedCategories).not.toHaveBeenCalled();
    expect(downvotedWith()).toBeUndefined();
  });

  // The two reads share a session lookup but not a fate: one failing must not
  // throw away what the other already found.
  it("still applies the preferences when the downvote read fails", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockResolvedValueOnce(new Map([["park", 4]]));
    mockGetDownvotedCategories.mockRejectedValueOnce(new Error("supabase down"));

    const response = await POST(postRequest(discoveryBody()));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(
      mockRankAttractions.mock.calls[0]?.[1]?.preferredCategoryWeights,
    ).toEqual(new Map([["park", 4]]));
    expect(downvotedWith()).toBeUndefined();
    expect(plan.orderedAttractions).toHaveLength(1);
  });

  it("still applies the downvotes when the preference read fails", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockRejectedValueOnce(new Error("supabase down"));
    mockGetDownvotedCategories.mockResolvedValueOnce(new Map([["food", 1]]));

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(downvotedWith()).toEqual(new Map([["food", 1]]));
  });

  it("applies the downvotes when topping up a named-stops walk too", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 30);
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.082, 34.78, 20),
    ]);
    mockGetDownvotedCategories.mockResolvedValueOnce(new Map([["shopping", 2]]));

    await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true }),
    );

    expect(downvotedWith()).toEqual(new Map([["shopping", 2]]));
  });
});

// Mirrors the downvote block for the positive side. These rows existed and were
// written on every post-walk rating long before anything read them back — the
// route is the piece that finally does, so "was it actually threaded into the
// ranking?" is the thing worth asserting.
describe("POST /api/walk-plan — saved upvotes", () => {
  beforeEach(resetMocks);

  function discoveryBody() {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
    };
  }

  function upvotedWith(): Map<string, number> | undefined {
    return mockRankAttractions.mock.calls[0]?.[1]?.upvotedCategories;
  }

  function downvotedWith(): Map<string, number> | undefined {
    return mockRankAttractions.mock.calls[0]?.[1]?.downvotedCategories;
  }

  // The count rides along with the category for the same reason it does on the
  // downvote side: the boost scales on it, so dropping it here would flatten
  // "liked museums on four walks" back down to "liked museums once".
  it("passes the saved upvotes and their counts into the ranking", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetUpvotedCategories.mockResolvedValueOnce(new Map([["museum", 3]]));

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(mockGetUpvotedCategories).toHaveBeenCalledWith(
      expect.anything(),
      "user-1",
    );
    expect(upvotedWith()).toEqual(new Map([["museum", 3]]));
  });

  it("passes nothing for a walker with no standing upvotes", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    await POST(postRequest(discoveryBody()));

    expect(upvotedWith()).toBeUndefined();
  });

  it("reads no upvotes for a walker who is not signed in", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(mockGetUpvotedCategories).not.toHaveBeenCalled();
    expect(upvotedWith()).toBeUndefined();
  });

  // Three reads now share the one session lookup but not a fate. The per-read
  // catch is what holds that up, and a third read is exactly where a `Promise.all`
  // that had been rewritten to a single outer catch would start silently
  // blanking the other two.
  it("still applies the other two reads when the upvote read fails", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockResolvedValueOnce(new Map([["park", 4]]));
    mockGetDownvotedCategories.mockResolvedValueOnce(new Map([["food", 2]]));
    mockGetUpvotedCategories.mockRejectedValueOnce(new Error("supabase down"));

    const response = await POST(postRequest(discoveryBody()));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(
      mockRankAttractions.mock.calls[0]?.[1]?.preferredCategoryWeights,
    ).toEqual(new Map([["park", 4]]));
    expect(downvotedWith()).toEqual(new Map([["food", 2]]));
    expect(upvotedWith()).toBeUndefined();
    expect(plan.orderedAttractions).toHaveLength(1);
  });

  it("still applies the upvotes when both other reads fail", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockRejectedValueOnce(new Error("supabase down"));
    mockGetDownvotedCategories.mockRejectedValueOnce(new Error("supabase down"));
    mockGetUpvotedCategories.mockResolvedValueOnce(new Map([["museum", 1]]));

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(upvotedWith()).toEqual(new Map([["museum", 1]]));
    expect(downvotedWith()).toBeUndefined();
  });

  it("applies the upvotes when topping up a named-stops walk too", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 30);
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.082, 34.78, 20),
    ]);
    mockGetUpvotedCategories.mockResolvedValueOnce(new Map([["nature", 2]]));

    await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true }),
    );

    expect(upvotedWith()).toEqual(new Map([["nature", 2]]));
  });
});

// The cold-start read: what everyone else voted up, fetched only when this
// walker has told us nothing at all. The condition is the feature — a fifth
// Supabase round trip on every walk would be the wrong trade, and a stranger's
// opinion applied over a walker's own would be the wrong ranking.
describe("POST /api/walk-plan — trending categories as a cold start", () => {
  beforeEach(resetMocks);

  function discoveryBody(preferredCategories?: string[]) {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
      ...(preferredCategories ? { preferredCategories } : {}),
    };
  }

  function trendingWith(): Map<string, number> | undefined {
    return mockRankAttractions.mock.calls[0]?.[1]?.trendingCategories;
  }

  async function plan(body: unknown = discoveryBody()) {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    return POST(postRequest(body));
  }

  it("reads the aggregate for a walker with nothing on file", async () => {
    mockGetTrendingCategoryCounts.mockResolvedValueOnce(
      new Map([["museum", 6]]),
    );

    const response = await plan();

    expect(response.status).toBe(200);
    expect(mockGetTrendingCategoryCounts).toHaveBeenCalledTimes(1);
    expect(trendingWith()).toEqual(new Map([["museum", 6]]));
  });

  // Each of these on its own means the walk can be ranked on something real, and
  // the aggregate is not read at all — not read and then discarded. A walker with
  // signal must not pay for a query whose answer would be ignored.
  it.each<[string, () => void, unknown]>([
    ["a category ticked for this walk", () => {}, discoveryBody(["museum"])],
    [
      "a standing taste still counting",
      () =>
        mockGetPreferredCategoryWeights.mockResolvedValueOnce(
          new Map([["park", 4]]),
        ),
      undefined,
    ],
    [
      "a stated dislike",
      () =>
        mockGetPreferredCategoryWeights.mockResolvedValueOnce(
          new Map([["shopping", -8]]),
        ),
      undefined,
    ],
    [
      "a tapped upvote",
      () => mockGetUpvotedCategories.mockResolvedValueOnce(new Map([["park", 1]])),
      undefined,
    ],
    [
      "a tapped downvote",
      () =>
        mockGetDownvotedCategories.mockResolvedValueOnce(new Map([["food", 1]])),
      undefined,
    ],
  ])("does not read the aggregate for a walker with %s", async (_label, arrange, body) => {
    arrange();
    mockGetTrendingCategoryCounts.mockResolvedValueOnce(
      new Map([["museum", 6]]),
    );

    const response = await plan(body ?? discoveryBody());

    expect(response.status).toBe(200);
    expect(mockGetTrendingCategoryCounts).not.toHaveBeenCalled();
    expect(trendingWith()).toBeUndefined();
  });

  // A POI downvote names one place, not a kind of place — it leaves the category
  // question exactly as open as it was, so the cold start still applies.
  it("still reads the aggregate for a walker who only rejected one place", async () => {
    mockGetDownvotedPoiKeys.mockResolvedValueOnce(new Set(["osm-node-99"]));
    mockGetTrendingCategoryCounts.mockResolvedValueOnce(
      new Map([["museum", 6]]),
    );

    await plan();

    expect(mockGetTrendingCategoryCounts).toHaveBeenCalledTimes(1);
    expect(trendingWith()).toEqual(new Map([["museum", 6]]));
  });

  it("reads nothing for a walker who is not signed in", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });

    const response = await plan();

    expect(response.status).toBe(200);
    expect(mockGetTrendingCategoryCounts).not.toHaveBeenCalled();
    expect(trendingWith()).toBeUndefined();
  });

  // The fallback of the fallback: a failed aggregate read costs the cold-start
  // nudge and nothing else. Preference-blind is what the app does today.
  it("plans the walk anyway when the aggregate read fails", async () => {
    mockGetTrendingCategoryCounts.mockRejectedValueOnce(
      new Error("function not deployed"),
    );

    const response = await plan();
    const built = await response.json();

    expect(response.status).toBe(200);
    expect(trendingWith()).toBeUndefined();
    expect(built.orderedAttractions).toHaveLength(1);
  });

  it("applies the aggregate when topping up a named-stops walk too", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 30);
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.082, 34.78, 20),
    ]);
    mockGetTrendingCategoryCounts.mockResolvedValueOnce(
      new Map([["nature", 2]]),
    );

    await POST(postRequest({ ...baseBody([named]), fillRemainingTime: true }));

    expect(trendingWith()).toEqual(new Map([["nature", 2]]));
  });
});

describe("POST /api/walk-plan — saved POI-level downvotes", () => {
  beforeEach(resetMocks);

  function discoveryBody() {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
    };
  }

  it("keeps a downvoted place out of the plan when Overpass rediscovers it", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("node/42", 32.081, 34.78, 20),
      makeAttraction("node/43", 32.082, 34.78, 20),
    ]);
    mockGetDownvotedPoiKeys.mockResolvedValueOnce(new Set(["node/42"]));

    const response = await POST(postRequest(discoveryBody()));
    const plan = await response.json();
    const seenIds = [
      ...plan.orderedAttractions.map((a: Attraction) => a.id),
      ...plan.droppedAttractions.map((a: Attraction) => a.id),
    ];

    expect(response.status).toBe(200);
    // Not merely dropped by the planner — never a candidate in the first place.
    expect(seenIds).toEqual(["node/43"]);
  });

  it("passes nothing for a walker who has never downvoted a place", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    await POST(postRequest(discoveryBody()));

    expect(
      mockRankAttractions.mock.calls[0]?.[1]?.downvotedPoiKeys,
    ).toBeUndefined();
  });

  it("reads no POI downvotes for a walker who is not signed in", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(mockGetDownvotedPoiKeys).not.toHaveBeenCalled();
  });

  // Four reads on one session lookup, still not one fate — a failed POI read
  // must cost the suppression and nothing else.
  it("still applies the other three reads when the POI read fails", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);
    mockGetPreferredCategoryWeights.mockResolvedValueOnce(new Map([["park", 4]]));
    mockGetDownvotedCategories.mockResolvedValueOnce(new Map([["food", 2]]));
    mockGetUpvotedCategories.mockResolvedValueOnce(new Map([["museum", 1]]));
    mockGetDownvotedPoiKeys.mockRejectedValueOnce(new Error("supabase down"));

    const response = await POST(postRequest(discoveryBody()));
    const plan = await response.json();
    const options = mockRankAttractions.mock.calls[0]?.[1];

    expect(response.status).toBe(200);
    expect(options?.preferredCategoryWeights).toEqual(new Map([["park", 4]]));
    expect(options?.downvotedCategories).toEqual(new Map([["food", 2]]));
    expect(options?.upvotedCategories).toEqual(new Map([["museum", 1]]));
    expect(options?.downvotedPoiKeys).toBeUndefined();
    expect(plan.orderedAttractions).toHaveLength(1);
  });
});

describe("POST /api/walk-plan — max end distance from origin", () => {
  beforeEach(resetMocks);

  function endDistanceBody(maxEndDistanceFromOriginMeters?: unknown) {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
      radiusMeters: 3000,
      maxEndDistanceFromOriginMeters,
    };
  }

  function discovered(): Attraction[] {
    return [
      makeAttraction("near", 32.081, 34.78, 20),
      makeAttraction("middle", 32.085, 34.78, 20),
      makeAttraction("far", 32.09, 34.78, 20),
    ];
  }

  it("makes the walk finish within the stated distance of the start", async () => {
    mockFetchAttractions.mockResolvedValueOnce(discovered());

    const response = await POST(postRequest(endDistanceBody(800)));
    const plan = await response.json();
    const last = plan.orderedAttractions.at(-1);

    expect(response.status).toBe(200);
    expect(last.id).not.toBe("far");
  });

  // The form's field is optional, and a blank one must not arrive as a zero —
  // a zero limit would empty every walk it touched.
  it.each([
    ["a blank field", undefined],
    ["something that is not a number", "soon"],
  ])("treats %s as no constraint at all", async (_label, value) => {
    mockFetchAttractions.mockResolvedValueOnce(discovered());

    const response = await POST(postRequest(endDistanceBody(value)));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(plan.orderedAttractions.at(-1).id).toBe("far");
  });

  // A zero is "back where I started": no stop is stripped, but the plan is ordered as
  // a loop and the way home counts (it used to be silently ignored, L4a).
  it("treats a zero as a loop: the way home counts, so the farthest stop no longer fits 90 min", async () => {
    mockFetchAttractions.mockResolvedValueOnce(discovered());

    const response = await POST(postRequest(endDistanceBody(0)));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(plan.orderedAttractions.map((a: { id: string }) => a.id).sort()).toEqual(["middle", "near"]); // far: 60 min of visits + 2 x 16.5 min of walking > 90
  });

  // A mid-walk rebuild posts the walker's current position as `lat`/`lng` and
  // the walk's real start as `endAnchor`. Without the anchor, "finish near my
  // car" would quietly re-anchor to wherever they had got to.
  it("measures the constraint from `endAnchor` when the rebuild moved the origin", async () => {
    mockFetchAttractions.mockResolvedValueOnce(discovered());

    const response = await POST(
      postRequest({
        ...endDistanceBody(400),
        // Re-planning from ~1.1 km north; the anchor stays at the start.
        lat: 32.09,
        lng: 34.78,
        endAnchor: origin,
      }),
    );
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(plan.orderedAttractions.at(-1).id).toBe("near");
  });

  it.each([
    ["a missing anchor", undefined],
    ["a half-parsed anchor", { lat: 32.08, lng: "west" }],
  ])("falls back to the origin for %s", async (_label, endAnchor) => {
    mockFetchAttractions.mockResolvedValueOnce(discovered());

    const response = await POST(
      postRequest({
        ...endDistanceBody(400),
        lat: 32.09,
        lng: 34.78,
        endAnchor,
      }),
    );
    const plan = await response.json();

    expect(response.status).toBe(200);
    // Measured from 32.09 the far stop is the one already in range.
    expect(plan.orderedAttractions.at(-1).id).toBe("far");
  });
});

describe("POST /api/walk-plan — retry loop", () => {
  beforeEach(resetMocks);

  function retryBody(extra: Record<string, unknown> = {}) {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
      ...extra,
    };
  }

  /** One 20-minute stop against a 90-minute budget — a collapsed plan. */
  function thin(): Attraction[] {
    return [makeAttraction("thin-1", 32.081, 34.78, 20)];
  }

  /** Enough to spend most of the budget. */
  function rich(): Attraction[] {
    return [
      makeAttraction("rich-1", 32.082, 34.78, 30),
      makeAttraction("rich-2", 32.083, 34.78, 30),
    ];
  }

  it("does not retry a plan that already fills the walker's time", async () => {
    mockFetchAttractions.mockResolvedValueOnce(rich());

    const response = await POST(postRequest(retryBody()));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(mockFetchAttractions).toHaveBeenCalledOnce();
    expect(mockRankAttractions).toHaveBeenCalledOnce();
    expect(plan.warnings.join(" ")).not.toContain("original settings");
  });

  it("retries a collapsed plan with a wider radius and keeps the better one", async () => {
    mockFetchAttractions.mockResolvedValueOnce(thin());
    mockFetchAttractions.mockResolvedValueOnce(rich());

    const response = await POST(postRequest(retryBody()));
    const plan = await response.json();
    const ids = plan.orderedAttractions.map((a: Attraction) => a.id);

    expect(response.status).toBe(200);
    expect(mockFetchAttractions).toHaveBeenCalledTimes(2);
    // Default 2000 m, then doubled.
    expect(mockFetchAttractions.mock.calls[0][1]).toBe(2000);
    expect(mockFetchAttractions.mock.calls[1][1]).toBe(4000);
    expect(ids).toEqual(["rich-1", "rich-2"]);
    expect(plan.warnings.join(" ")).toContain("4000 m");
  });

  it("keeps the first plan when the relaxed retry comes back worse", async () => {
    mockFetchAttractions.mockResolvedValueOnce(thin());
    mockFetchAttractions.mockResolvedValueOnce([]);

    const response = await POST(postRequest(retryBody()));
    const plan = await response.json();
    const ids = plan.orderedAttractions.map((a: Attraction) => a.id);

    expect(ids).toEqual(["thin-1"]);
    // A relaxation that did not win is not announced to the walker.
    expect(plan.warnings.join(" ")).not.toContain("original settings");
  });

  it("stops at the attempt cap when nothing ever improves", async () => {
    mockFetchAttractions.mockResolvedValue(thin());

    const response = await POST(
      postRequest(
        // An end-distance constraint gives the ladder a second, distinct rung;
        // without one the two relaxations collapse to the same parameters.
        retryBody({ maxEndDistanceFromOriginMeters: 5000 }),
      ),
    );
    const plan = await response.json();

    expect(response.status).toBe(200);
    // One attempt per ranking pass: the first plus both relaxations, no more.
    expect(mockRankAttractions).toHaveBeenCalledTimes(3);
    expect(plan.orderedAttractions).toHaveLength(1);
  });

  it("does not spend an attempt on a relaxation that changes nothing", async () => {
    mockFetchAttractions.mockResolvedValue(thin());

    // Already at the radius clamp with no end-distance limit, so both rungs of
    // the ladder resolve to the request that was just tried.
    const response = await POST(postRequest(retryBody({ radiusMeters: 10_000 })));

    expect(response.status).toBe(200);
    expect(mockRankAttractions).toHaveBeenCalledOnce();
    expect(mockFetchAttractions).toHaveBeenCalledOnce();
  });

  it("does not retry a re-timing of stops the walker is already walking", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 10);

    const response = await POST(postRequest(baseBody([named])));
    const plan = await response.json();

    expect(response.status).toBe(200);
    // Explicit-only mode discovers nothing, so there is nothing to relax.
    expect(mockFetchAttractions).not.toHaveBeenCalled();
    expect(plan.orderedAttractions.map((a: Attraction) => a.id)).toEqual([
      "named",
    ]);
  });
});

// The other half of "bring me 3 famous places in Tel Aviv". The extraction
// schema now carries a count and a notability ask (`place-extractor.test.ts`),
// and the ranker knows what to do with the notability ask
// (`attraction-ranker.test.ts`) — what was never asserted is that this route
// turns either of them into a different walk.
describe("POST /api/walk-plan — a stated stop count and a famous-places ask", () => {
  beforeEach(resetMocks);

  // Ten cheap stops in a line, each a minute's visit and ~11 m apart, so the
  // time budget is nowhere near binding and the only thing that can hold the
  // walk down to N stops is the count itself.
  function tenCheapStops(): Attraction[] {
    return Array.from({ length: 10 }, (_, i) =>
      makeAttraction(`osm-${i}`, 32.0801 + i * 0.0001, 34.78, 1),
    );
  }

  function discoveryBody(extra: Record<string, unknown> = {}) {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 240,
      walkingPaceMinPerKm: 15,
      ...extra,
    };
  }

  async function planStopCount(extra: Record<string, unknown>): Promise<number> {
    mockFetchAttractions.mockResolvedValueOnce(tenCheapStops());
    const response = await POST(postRequest(discoveryBody(extra)));
    const plan = await response.json();
    return plan.orderedAttractions.length;
  }

  it("hands back at most three stops when the prompt stated no count and asked to explore nothing", async () => {
    // A generous budget used to fill the walk to MAX_WALK_STOPS because nothing else capped it.
    expect(await planStopCount({})).toBe(3);
  });

  it("an explore request keeps the old ceiling of eight", async () => {
    expect(await planStopCount({ explore: true })).toBe(8);
  });

  it("ranks without exploration by default, and with it only when asked", async () => {
    mockRankAttractions.mockClear();
    await planStopCount({});
    expect(mockRankAttractions.mock.calls.at(-1)![1]).toMatchObject({ allowExploration: false });
    mockRankAttractions.mockClear();
    await planStopCount({ explore: true });
    expect(mockRankAttractions.mock.calls.at(-1)![1]).toMatchObject({ allowExploration: true });
    mockRankAttractions.mockClear();
    await planStopCount({ explore: "yes" });
    expect(mockRankAttractions.mock.calls.at(-1)![1]).toMatchObject({ allowExploration: false });
  });

  it("hands back exactly the number of stops the walker asked for", async () => {
    expect(await planStopCount({ stopCount: 3 })).toBe(3);
  });

  it("lets the time budget win when it is the tighter of the two", async () => {
    // Room for two of these stops, not the five that were asked for: a count is
    // a ceiling on top of the budget, never a licence to overrun it.
    mockFetchAttractions.mockResolvedValueOnce(
      Array.from({ length: 5 }, (_, i) =>
        makeAttraction(`osm-${i}`, 32.081 + i * 0.002, 34.78, 20),
      ),
    );
    const response = await POST(
      postRequest({
        lat: origin.lat,
        lng: origin.lng,
        availableMinutes: 50,
        walkingPaceMinPerKm: 15,
        stopCount: 5,
      }),
    );
    const plan = await response.json();

    expect(plan.orderedAttractions.length).toBeLessThan(5);
  });

  it("clamps a count larger than a walk can hold", async () => {
    expect(await planStopCount({ stopCount: 50 })).toBe(8);
  });

  it("ignores a count that is not a usable number of stops", async () => {
    expect(await planStopCount({ stopCount: 0 })).toBe(3);
    expect(await planStopCount({ stopCount: -2 })).toBe(3);
    expect(await planStopCount({ stopCount: "three" })).toBe(3);
  });

  it("counts the stops the walker named against the count they asked for", async () => {
    // "3 places, and one of them is Habima Square" is a walk of three stops,
    // not of one named stop plus three more.
    const named = makeAttraction("named", 32.0805, 34.78, 1);
    // Spread ~110 m apart and well clear of the named stop, so nothing is
    // dropped as a duplicate of it and the count is the only thing binding.
    mockFetchAttractions.mockResolvedValueOnce(
      Array.from({ length: 6 }, (_, i) =>
        makeAttraction(`osm-${i}`, 32.09 + i * 0.001, 34.78, 1),
      ),
    );

    const response = await POST(
      postRequest({
        ...baseBody([named], 240),
        fillRemainingTime: true,
        stopCount: 3,
      }),
    );
    const plan = await response.json();
    const ids = plan.orderedAttractions.map((a: Attraction) => a.id);

    expect(ids).toContain("named");
    expect(ids).toHaveLength(3);
  });

  it("passes the famous-places ask into the ranking, and nothing when it was not asked", async () => {
    mockFetchAttractions.mockResolvedValueOnce(tenCheapStops());
    await POST(postRequest(discoveryBody({ notableOnly: true })));
    expect(mockRankAttractions.mock.calls[0]?.[1]?.notableOnly).toBe(true);

    resetMocks();
    mockFetchAttractions.mockResolvedValueOnce(tenCheapStops());
    await POST(postRequest(discoveryBody()));
    expect(mockRankAttractions.mock.calls[0]?.[1]?.notableOnly).toBe(false);
  });

  it("puts the well-known stops on a famous-places walk", async () => {
    // Two anonymous viewpoints (base 10) against two shops (base 4) carrying
    // wikidata + wikipedia. Only the ×4 notability weighting can invert that,
    // so this measures the ask reaching the ranker through the route, not the
    // ranker's own arithmetic.
    const candidates: Attraction[] = [
      {
        ...makeAttraction("plain-a", 32.0801, 34.78, 1),
        category: "viewpoint",
      },
      {
        ...makeAttraction("plain-b", 32.0802, 34.78, 1),
        category: "viewpoint",
      },
      {
        ...makeAttraction("famous-a", 32.0803, 34.78, 1),
        category: "shopping",
        tags: { wikidata: "Q1", wikipedia: "en:A" },
      },
      {
        ...makeAttraction("famous-b", 32.0804, 34.78, 1),
        category: "shopping",
        tags: { wikidata: "Q2", wikipedia: "en:B" },
      },
    ];

    mockFetchAttractions.mockResolvedValueOnce(candidates);

    const response = await POST(
      postRequest(discoveryBody({ stopCount: 2, notableOnly: true })),
    );
    const plan = await response.json();
    const ids = plan.orderedAttractions.map((a: Attraction) => a.id).sort();

    expect(ids).toEqual(["famous-a", "famous-b"]);
  });
});

// The clock every stored category preference decays on. Counted here rather
// than per API call, because "the walker used the app to plan a walk" is the
// unit the decay is meant to measure — see `CATEGORY_HALF_LIFE_SESSIONS`.
describe("POST /api/walk-plan — counting the walker's sessions", () => {
  beforeEach(resetMocks);

  function discoveryBody(extra: Record<string, unknown> = {}) {
    return {
      lat: origin.lat,
      lng: origin.lng,
      availableMinutes: 90,
      walkingPaceMinPerKm: 15,
      ...extra,
    };
  }

  it("counts one session for a signed-in walker whose walk was built", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody({ learnPreferences: true })));

    expect(response.status).toBe(200);
    expect(mockRecordWalkSession).toHaveBeenCalledTimes(1);
  });

  it("does not count a session without learning consent", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    await POST(postRequest(discoveryBody()));

    expect(mockRecordWalkSession).not.toHaveBeenCalled();
  });

  // The retry ladder can build a plan up to three times for one request. That is
  // one walk the walker asked for, not three uses of the app.
  it("counts one session however many times the plan was retried", async () => {
    // Every attempt comes back empty, which is what makes the route exhaust the
    // ladder rather than stopping at a good first plan.
    mockFetchAttractions.mockResolvedValue([]);

    await POST(postRequest(discoveryBody({ learnPreferences: true })));

    expect(mockFetchAttractions.mock.calls.length).toBeGreaterThan(1);
    expect(mockRecordWalkSession).toHaveBeenCalledTimes(1);
  });

  // The pace-triggered rebuild re-times a walk already under way, several times
  // over a single afternoon. Counting those would burn a walker's whole decay
  // budget on one walk — the opposite of what a usage clock is for.
  it("does not count a pace-triggered rebuild of a walk already in progress", async () => {
    const named = makeAttraction("named", 32.081, 34.78, 20);

    const response = await POST(
      postRequest(discoveryBody({ explicitAttractions: [named] })),
    );

    expect(response.status).toBe(200);
    expect(mockRecordWalkSession).not.toHaveBeenCalled();
  });

  it("counts nothing for a walker who is not signed in", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody()));

    expect(response.status).toBe(200);
    expect(mockRecordWalkSession).not.toHaveBeenCalled();
  });

  // Best effort, like every other write on this path: a session that could not
  // be counted costs one step of decay, never the walk the walker asked for.
  it("still answers the walk when the session could not be counted", async () => {
    mockRecordWalkSession.mockRejectedValue(new Error("refused"));
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("osm-1", 32.081, 34.78, 20),
    ]);

    const response = await POST(postRequest(discoveryBody()));
    const plan = await response.json();

    expect(response.status).toBe(200);
    expect(plan.orderedAttractions).toHaveLength(1);
  });
});

describe("POST /api/walk-plan — forward-only add-a-stop", () => {
  beforeEach(resetMocks);

  const named = makeAttraction("named", 32.0805, 34.78, 1);

  it("runs one discovery pass when the walker is heading somewhere", async () => {
    await POST(
      postRequest({
        ...baseBody([named]),
        fillRemainingTime: true,
        heading: 0,
      }),
    );

    expect(mockFetchAttractions).toHaveBeenCalledTimes(1);
  });

  it("still widens and retries a fill without a heading", async () => {
    await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true }),
    );

    expect(mockFetchAttractions.mock.calls.length).toBeGreaterThan(1);
  });
});

describe("POST /api/walk-plan — excludeIds (places already visited or dropped)", () => {
  beforeEach(resetMocks);

  const named = makeAttraction("named", 32.081, 34.78, 20);

  it("a fill never brings back a place named in excludeIds", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("visited-one", 32.082, 34.78, 15),
      makeAttraction("fresh-one", 32.083, 34.78, 15),
    ]);

    const response = await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true, excludeIds: ["visited-one"] }),
    );
    const plan = await response.json();
    const seen = [
      ...plan.orderedAttractions.map((a: Attraction) => a.id),
      ...plan.droppedAttractions.map((a: Attraction) => a.id),
    ];

    expect(seen).not.toContain("visited-one");
    expect(seen).toContain("fresh-one");
    expect(seen).toContain("named");
  });

  it("without excludeIds the same place is offered (the filter is what removes it)", async () => {
    mockFetchAttractions.mockResolvedValueOnce([
      makeAttraction("visited-one", 32.082, 34.78, 15),
      makeAttraction("fresh-one", 32.083, 34.78, 15),
    ]);

    const response = await POST(postRequest({ ...baseBody([named]), fillRemainingTime: true }));
    const plan = await response.json();
    const seen = [
      ...plan.orderedAttractions.map((a: Attraction) => a.id),
      ...plan.droppedAttractions.map((a: Attraction) => a.id),
    ];

    expect(seen).toContain("visited-one");
  });

  it("open discovery skips them too, and a stop the client names itself is kept", async () => {
    mockFetchAttractions.mockResolvedValue([
      makeAttraction("visited-one", 32.082, 34.78, 15),
      makeAttraction("fresh-one", 32.083, 34.78, 15),
    ]);

    const open = await POST(
      postRequest({ lat: origin.lat, lng: origin.lng, availableMinutes: 90, walkingPaceMinPerKm: 15, excludeIds: ["visited-one"] }),
    );
    const openIds = (await open.json()).orderedAttractions.map((a: Attraction) => a.id);
    expect(openIds).not.toContain("visited-one");
    expect(openIds).toContain("fresh-one");

    // The client's own explicit list is its decision, not discovery's.
    const kept = await POST(
      postRequest({ ...baseBody([makeAttraction("visited-one", 32.082, 34.78, 15)]), excludeIds: ["visited-one"] }),
    );
    expect((await kept.json()).orderedAttractions.map((a: Attraction) => a.id)).toContain("visited-one");
  });

  it("excludeCategories keeps a kind out of discovery, never out of the client's own stops", async () => {
    const park = { ...makeAttraction("a-park", 32.082, 34.78, 15), category: "park" as const };
    mockFetchAttractions.mockResolvedValue([park, makeAttraction("fresh-one", 32.083, 34.78, 15)]);
    const fill = await POST(postRequest({ ...baseBody([named]), fillRemainingTime: true, excludeCategories: ["park", 7] }));
    const filled = await fill.json();
    const seen = [...filled.orderedAttractions, ...filled.droppedAttractions].map((a: Attraction) => a.id);
    expect(seen).not.toContain("a-park");
    expect(seen).toContain("fresh-one");

    const open = await POST(postRequest({ lat: origin.lat, lng: origin.lng, availableMinutes: 90, walkingPaceMinPerKm: 15, excludeCategories: ["park"] }));
    expect((await open.json()).orderedAttractions.map((a: Attraction) => a.id)).not.toContain("a-park");

    const kept = await POST(postRequest({ ...baseBody([park]), excludeCategories: ["park"] }));
    expect((await kept.json()).orderedAttractions.map((a: Attraction) => a.id)).toContain("a-park");
  });

  it("ignores a malformed excludeIds", async () => {
    mockFetchAttractions.mockResolvedValueOnce([makeAttraction("fresh-one", 32.083, 34.78, 15)]);
    const response = await POST(
      postRequest({ ...baseBody([named]), fillRemainingTime: true, excludeIds: "visited-one" }),
    );
    expect(response.status).toBe(200);
  });
});

describe("POST /api/walk-plan with a presetGeometry mid-walk (what an approved proposal card sends)", () => {
  const stops = [makeAttraction("s1", 32.082, 34.78, 15), makeAttraction("s2", 32.085, 34.781, 15)];
  const preset = [origin, { lat: 32.082, lng: 34.78 }, { lat: 32.085, lng: 34.781 }];
  const body = (over: Record<string, unknown> = {}) => ({
    ...baseBody(stops),
    fixedOrder: true,
    returnTo: origin,
    endAnchor: origin,
    excludeIds: [],
    ...over,
  });

  it("shows the previewed line as is, without asking the router, when the walker is still where the preview started", async () => {
    const res = await POST(postRequest(body({ presetGeometry: preset })));
    expect(res.status).toBe(200);
    expect((await res.json()).geometry).toEqual(preset);
    expect(mockGetDirections).not.toHaveBeenCalled();
  });

  it("ignores the preset when the walker has moved more than 100 m, so the line is routed from here (the fixed-order rebuild)", async () => {
    // origin 200 m north of the preset's first point
    const moved = { ...body({ presetGeometry: preset }), lat: origin.lat + 0.0018 };
    const res = await POST(postRequest(moved));
    expect(res.status).toBe(200);
    expect((await res.json()).geometry).not.toEqual(preset);
  });

  it("ignores the preset when the order is not fixed", async () => {
    const res = await POST(postRequest(body({ presetGeometry: preset, fixedOrder: undefined })));
    expect((await res.json()).geometry).not.toEqual(preset);
  });
});

describe("POST /api/walk-plan: a loop that does not walk a street twice", () => {
  beforeEach(() => {
    resetMocks();
    const router = ladder();
    mockGetDirections.mockImplementation(async (req: { coordinates: number[][]; options?: { avoid_polygons?: AvoidPolygons } }) => {
      const path = await router(req.coordinates.map(([lng, lat]) => ({ lat, lng })), req.options?.avoid_polygons ?? null);
      return { routes: [{ geometry: encodePolyline(path), segments: [] }] };
    });
    vi.stubEnv("ORS_API_KEY", "test-key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const body = (extra: Record<string, unknown>) => ({
    lat: START.lat,
    lng: START.lng,
    availableMinutes: 90,
    walkingPaceMinPerKm: 15,
    explicitAttractions: [makeAttraction("gan", GAN_MEIR.lat, GAN_MEIR.lng, 5), makeAttraction("falafel", FALAFEL.lat, FALAFEL.lng, 5)],
    fixedOrder: true,
    maxEndDistanceFromOriginMeters: 0,
    returnTo: START,
    ...extra,
  });

  it("comes home on the other street, and the totals count the longer way", async () => {
    const plain = await (await POST(postRequest(body({})))).json();
    const clean = await (await POST(postRequest(body({ noRepeat: true })))).json();
    expect(plain.routeQuality.repeatedKm).toBeGreaterThanOrEqual(0.6);
    expect(clean.routeQuality.repeatedKm).toBeLessThanOrEqual(0.05);
    expect(clean.routeQuality.closesLoop).toBe(true);
    const extraM = clean.totalDistanceMeters - plain.totalDistanceMeters;
    expect(extraM).toBeGreaterThan(180);
    expect(extraM).toBeLessThan(320);
    expect(clean.totalMinutes - plain.totalMinutes).toBeCloseTo((extraM / 1000) * 15, 3);
    // The preview's line, sent back at approve, is shown as is with the same totals.
    const again = await (await POST(postRequest(body({ noRepeat: true, presetGeometry: clean.geometry })))).json();
    expect(Math.abs(again.totalMinutes - clean.totalMinutes)).toBeLessThan(0.5);
  });

  it("takes the walked track into account, and ignores a track that is not a list of points", async () => {
    const walked = await ladder()([START, GAN_MEIR]);
    const from = { lat: GAN_MEIR.lat, lng: GAN_MEIR.lng, explicitAttractions: [makeAttraction("falafel", FALAFEL.lat, FALAFEL.lng, 5)] };
    const res = await (await POST(postRequest(body({ ...from, noRepeat: true, avoidTrack: walked })))).json();
    expect(res.geometry.every((p: Coordinates) => haversineDistance(p, { lat: START.lat, lng: 34.9476 }) > 30)).toBe(true);
    const bad = await POST(postRequest(body({ noRepeat: true, avoidTrack: [{ lat: "x" }, null, 4] })));
    expect(bad.status).toBe(200);
  });
});

describe("POST /api/walk-plan: filling a loop counts the walk home", () => {
  beforeEach(resetMocks);

  it("does not fill time the way back will take", async () => {
    // 1.1 km out at 15 min/km: 17 min there, 5 at the stop, 17 back. Of 40 minutes nothing is left to fill.
    const far = makeAttraction("far", 32.09, 34.78, 5);
    mockFetchAttractions.mockResolvedValue([makeAttraction("osm-1", 32.0801, 34.78, 20)]);
    await POST(postRequest({ ...baseBody([far], 40), fillRemainingTime: true, maxEndDistanceFromOriginMeters: 0 }));
    expect(mockFetchAttractions).not.toHaveBeenCalled();
  });
});

describe("POST /api/walk-plan: a steered way out is paid for", () => {
  beforeEach(() => {
    resetMocks();
    mockGetDirections.mockImplementation(async (req: { coordinates: number[][]; options?: { avoid_polygons?: AvoidPolygons } }) => {
      const pts = req.coordinates.map(([lng, lat]) => ({ lat, lng }));
      // The leg out of the walker's position bows north when it is steered off the walked street.
      const bow = pts.length === 2 && req.options?.avoid_polygons && Math.abs(pts[0].lng - GAN_MEIR.lng) < 1e-6;
      const path = bow ? [pts[0], { lat: pts[0].lat + 0.0006, lng: (pts[0].lng + pts[1].lng) / 2 }, pts[1]] : pts;
      return { routes: [{ geometry: encodePolyline(path), segments: [] }] };
    });
    vi.stubEnv("ORS_API_KEY", "test-key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("the totals are the length of the line shown, way out included", async () => {
    const body = {
      lat: GAN_MEIR.lat, lng: GAN_MEIR.lng, availableMinutes: 90, walkingPaceMinPerKm: 15,
      explicitAttractions: [makeAttraction("falafel", FALAFEL.lat, FALAFEL.lng, 5)], fixedOrder: true,
      maxEndDistanceFromOriginMeters: 0, returnTo: START, noRepeat: true, avoidTrack: [START, GAN_MEIR],
    };
    const plan = await (await POST(postRequest(body))).json();
    expect(plan.geometry.some((p: Coordinates) => p.lat > GAN_MEIR.lat + 0.0005)).toBe(true);
    expect(Math.abs(plan.totalDistanceMeters - lengthM(plan.geometry))).toBeLessThan(5);
    expect(plan.totalMinutes).toBeCloseTo((plan.totalDistanceMeters / 1000) * 15 + 5, 1);
  });
});

describe("POST /api/walk-plan: the owner's loop sentence on the ladder streets", () => {
  beforeEach(() => {
    resetMocks();
    const router = ladder();
    mockGetDirections.mockImplementation(async (req: { coordinates: number[][]; options?: { avoid_polygons?: AvoidPolygons } }) => {
      const path = await router(req.coordinates.map(([lng, lat]) => ({ lat, lng })), req.options?.avoid_polygons ?? null);
      return { routes: [{ geometry: encodePolyline(path), segments: [] }] };
    });
    vi.stubEnv("ORS_API_KEY", "test-key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds a loop home that walks no street twice", async () => {
    const said = opsFromText("תעשה שהמסלול יחזור לאותו מקום שהתחלתי וגם שלא נחזור על אותו רחוב פעמיים");
    const loop = said.some((o) => o.op === "set_loop" && o.on);
    const noRepeat = said.some((o) => o.op === "set_no_repeat" && o.on);
    expect([loop, noRepeat]).toEqual([true, true]);
    const plan = await (
      await POST(
        postRequest({
          lat: START.lat,
          lng: START.lng,
          availableMinutes: 90,
          walkingPaceMinPerKm: 15,
          explicitAttractions: [makeAttraction("gan", GAN_MEIR.lat, GAN_MEIR.lng, 5), makeAttraction("falafel", FALAFEL.lat, FALAFEL.lng, 5)],
          fixedOrder: true,
          maxEndDistanceFromOriginMeters: loop ? 0 : undefined,
          returnTo: START,
          noRepeat,
        }),
      )
    ).json();
    const quality = analyzeRoute(plan.geometry, [], { closeTo: START });
    expect(quality.closesLoop).toBe(true);
    expect(quality.repeatedKm).toBe(0);
  });
});
