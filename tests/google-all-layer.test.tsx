// "All from Google": the same one search shows every place it returned; only the top-rated ones are starred.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const at = (lat: number, lng: number) => ({ lat: () => lat, lng: () => lng });
const searchNearby = vi.fn(async () => ({
  places: [
    { id: "good", displayName: "Good cafe", location: at(32.1001, 34.8), rating: 4.7, userRatingCount: 300, primaryType: "cafe" },
    { id: "few", displayName: "Few reviews", location: at(32.1002, 34.8), rating: 4.9, userRatingCount: 3, primaryType: "cafe" },
    { id: "low", displayName: "Low rating", location: at(32.1003, 34.8), rating: 3.1, userRatingCount: 900, primaryType: "cafe" },
    { id: "none", displayName: "No rating", location: at(32.1004, 34.8), primaryType: "cafe" },
  ],
}));
const library = { Place: { searchNearby }, SearchNearbyRankPreference: { POPULARITY: 1 } };
const fakeMap = {
  getCenter: () => at(32.1, 34.8),
  getZoom: () => 15,
  getBounds: () => undefined,
  addListener: () => ({ remove: () => undefined }),
};
vi.mock("@vis.gl/react-google-maps", () => ({ AdvancedMarker: () => null, InfoWindow: () => null, useMap: () => fakeMap, useMapsLibrary: () => library }));

const { GoogleRecommendedLayer, resetRatedMemory } = await import("@/components/map/GoogleRecommendedLayer");

const storage = () => {
  let store: Record<string, string> = {};
  return { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k], clear: () => void (store = {}) };
};
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", storage());
  vi.stubGlobal("sessionStorage", storage());
  searchNearby.mockClear();
  resetRatedMemory();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("all from Google", () => {
  it("top rated alone shows only the starred place; 'all' shows every result with no new search", async () => {
    const spots = vi.fn();
    const view = render(<GoogleRecommendedLayer enabled onSpots={spots} />);
    await wait(1600);
    expect(searchNearby).toHaveBeenCalledTimes(1);
    expect(spots.mock.lastCall?.[0].map((s: { name: string }) => s.name)).toEqual(["Good cafe"]);

    view.rerender(<GoogleRecommendedLayer enabled showAll onSpots={spots} />);
    await wait(2000);
    expect(spots.mock.lastCall?.[0].map((s: { name: string }) => s.name).sort()).toEqual(["Few reviews", "Good cafe", "Low rating", "No rating"]);
    expect(searchNearby).toHaveBeenCalledTimes(1);
  });
});
