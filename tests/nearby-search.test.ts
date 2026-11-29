// @vitest-environment jsdom
/** R6-5 E1: one Places call per search, in the walker's language, with a session and a daily cap. */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SEARCHES_PER_SESSION, searchAround, sortPlaces, type NearbyPlace } from "@/lib/places/nearby-search";

const at = (lat: number, lng: number) => ({ lat: () => lat, lng: () => lng });
function lib(places: unknown[] = []) {
  const searchNearby = vi.fn(async (_req: Record<string, unknown>) => ({ places }));
  return { lib: { Place: { searchNearby }, SearchNearbyRankPreference: { POPULARITY: "POPULARITY" } }, searchNearby };
}
const CENTER = { lat: 32.08, lng: 34.78 };

beforeEach(() => {
  sessionStorage.clear();
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
});

describe("searchAround", () => {
  it("makes exactly one searchNearby call for every kind of place, in Hebrew for the Hebrew UI", async () => {
    const { lib: l, searchNearby } = lib([{ id: "p1", displayName: "קפה נחת", location: at(32.081, 34.78), rating: 4.7, userRatingCount: 1240, primaryType: "cafe" }]);
    const r = await searchAround(l as never, CENTER, { lang: "he", radius: 1500 });
    expect(searchNearby).toHaveBeenCalledTimes(1);
    const req = searchNearby.mock.calls[0][0];
    expect(req.language).toBe("he");
    expect(req.maxResultCount).toBe(20);
    expect((req.includedPrimaryTypes as string[]).length).toBeGreaterThan(10);
    expect(r.ok && r.places[0]).toMatchObject({ placeId: "p1", name: "קפה נחת", group: "food", rating: 4.7, ratingCount: 1240 });
  });

  it("the search after the session cap is refused with the Hebrew line, and makes no call", async () => {
    const { lib: l, searchNearby } = lib();
    for (let i = 0; i < SEARCHES_PER_SESSION; i += 1) expect((await searchAround(l as never, CENTER, { lang: "he", radius: 1500 })).ok).toBe(true);
    const over = await searchAround(l as never, CENTER, { lang: "he", radius: 1500 });
    expect(over).toEqual({ ok: false, message: "הגעת למגבלת החיפושים להיום" });
    expect(searchNearby).toHaveBeenCalledTimes(SEARCHES_PER_SESSION);
  });
});

describe("sortPlaces", () => {
  const p = (name: string, rating: number, ratingCount: number, distM: number): NearbyPlace => ({ placeId: name, name, lat: 0, lng: 0, rating, ratingCount, distM, group: "food" });
  const set = [p("near-good", 4.5, 900, 100), p("far-best", 4.9, 300, 2500), p("few-reviews", 5, 3, 50)];
  it("recommended and highest rated order the same places differently", () => {
    const rec = sortPlaces(set, "recommended", 1500).map((x) => x.name);
    const top = sortPlaces(set, "rating", 1500).map((x) => x.name);
    expect(rec[0]).toBe("near-good");
    expect(top).toEqual(["far-best", "near-good"]); // fewer than 25 reviews is not "highest rated"
  });
});
