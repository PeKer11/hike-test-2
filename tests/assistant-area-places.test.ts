/** Google places are kept in a town by the town in their address; their coordinates never meet the outline. */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));
const nearby = vi.fn();
vi.mock("@/lib/api/google-places-client", () => ({ searchNearbyPlaces: (...a: unknown[]) => nearby(...a), searchNearbyTypes: (...a: unknown[]) => nearby(...a), searchTextPlaces: vi.fn(async () => []) }));
const TOWN = { names: ["תל אביב"], parents: [], neighbourhood: false };
const OUTLINE = [[[34.7, 32.0], [34.8, 32.0], [34.8, 32.1], [34.7, 32.1], [34.7, 32.0]]];
vi.mock("@/lib/walk/town-boundary", () => ({ fetchTownArea: vi.fn(async () => TOWN), fetchTownBoundary: vi.fn(async () => OUTLINE), fetchTownFootprint: vi.fn(async () => OUTLINE) }));
const geometry = vi.fn();
vi.mock("@/lib/walk/loop-search", async (orig) => {
  const real = await orig<typeof import("@/lib/walk/loop-search")>();
  return { ...real, insideBoundary: (...a: Parameters<typeof real.insideBoundary>) => { geometry(a[0]); return real.insideBoundary(...a); } };
});

import { EMPTY_STATE, expireCandidates, type AssistantState } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { runTool } from "@/lib/assistant/tools";

afterEach(() => {
  nearby.mockReset();
  geometry.mockClear();
});

const origin = { lat: 32.07, lng: 34.77 };
const google = (name: string, locality: string[], north = 0.003) => ({
  placeId: `id-${name}`, name, coordinates: { lat: origin.lat + north, lng: origin.lng }, primaryType: "cafe", types: ["cafe"], rating: 4.6, ratingCount: 100, area: { locality, sub: [], country: "ישראל" },
});
const results = () => [google("בעיר", ["תל אביב-יפו"]), google("בעיר השכנה", ["רמת גן"], 0.004), google("בלי יישוב", [], 0.005)];
const state = (over: Partial<AssistantState> = {}): AssistantState => ({ ...EMPTY_STATE, origin, limitsSettled: true, params: { stayInArea: "תל אביב" }, ...over });
const names = (s: AssistantState) => s.candidates.map((c) => c.name);

describe("a walk in a town keeps Google places by their address", () => {
  it("find_nearby drops the neighbour town although it is inside the outline, and counts the unplaced one", async () => {
    nearby.mockResolvedValue(results());
    const run = await runTool("find_nearby", JSON.stringify({ category: "food" }), state());
    expect(names(run.state)).toEqual(["בעיר"]);
    expect(run.output).toContain("1 places with no town");
    expect(geometry).not.toHaveBeenCalled();
  });

  it("the theme search does the same", async () => {
    nearby.mockResolvedValue(results());
    const run = await runTool("find_theme_places", "{}", state({ params: { stayInArea: "תל אביב", theme: { kinds: ["cafe_sweets"], only: true } } }));
    expect(names(run.state)).toEqual(["בעיר"]);
    expect(geometry).not.toHaveBeenCalled();
  });

  it("find_clean_walk's pool leaves the neighbour town out", async () => {
    const candidates = results().map((p, i) => ({ id: `c${i + 1}`, name: p.name, placeId: p.placeId, coordinates: p.coordinates, category: "food" as const, area: p.area }));
    const run = await runTool("find_clean_walk", JSON.stringify({ count: 2 }), state({ candidates }));
    expect(run.output).toContain("only 1 usable places");
    expect(geometry).not.toHaveBeenCalled();
  });

  it("after a day the address is emptied but the place stays marked as Google's", () => {
    const old = { id: "c1", name: "א", placeId: "id-a", coordinates: origin, category: "food" as const, area: { locality: ["תל אביב-יפו"], sub: [] }, fetchedAt: 0 };
    expect(expireCandidates([old], 25 * 3_600_000)[0].area).toEqual({ locality: [], sub: [] });
  });

  it("stored addresses are cut to short names", () => {
    const stored = asState({ candidates: [{ id: "c1", name: "א", placeId: "id-a", coordinates: origin, category: "food", area: { locality: ["x".repeat(500), 7], sub: "nope" } }] });
    expect(stored.candidates[0].area!.locality).toHaveLength(1);
    expect(stored.candidates[0].area!.locality[0].length).toBeLessThanOrEqual(80);
    expect(stored.candidates[0].area!.sub).toEqual([]);
  });
});
