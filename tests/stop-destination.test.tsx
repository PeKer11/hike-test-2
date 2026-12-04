import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn() }));
vi.mock("@/lib/api/google-places-client", async (orig) => ({
  ...(await orig<typeof import("@/lib/api/google-places-client")>()),
  searchTextPlaces: vi.fn(),
  searchNearbyPlaces: vi.fn(async () => []),
}));

import { WalkPlanResults } from "@/components/route/WalkPlanResults";
import { categoryOfGooglePlace, searchTextPlaces } from "@/lib/api/google-places-client";
import { EMPTY_STATE, expireCandidates, isDestinationStop, visitMinutesAt, type Candidate } from "@/lib/assistant/state";
import { runTool } from "@/lib/assistant/tools";
import { CATEGORY_TYPES, categoryOfGoogleTypes, finishLabel, isLodgingTypes, stopTypeLine } from "@/lib/places/google-kind";
import type { WalkPlan } from "@/lib/types";

afterEach(cleanup);

describe("Google types become our categories", () => {
  it.each([
    ["coffee_shop", "food"], ["thai_restaurant", "food"], ["bar", "food"], ["food_court", "food"],
    ["art_gallery", "museum"], ["garden", "park"], ["historical_place", "landmark"],
    ["hindu_temple", "religious"], ["buddhist_temple", "religious"], ["scenic_spot", "viewpoint"],
    ["book_store", "shopping"], ["shopping_mall", "shopping"], ["beach", "nature"], ["nature_reserve", "nature"], ["hiking_area", "nature"],
    ["lodging", "other"], ["hotel", "other"], ["hostel", "other"], ["resort_hotel", "other"], ["bank", "other"],
  ])("%s -> %s", (type, category) => {
    expect(categoryOfGoogleTypes(type, [type])).toBe(category);
  });

  it("marks lodging, and a hotel that also has a restaurant stays a hotel", () => {
    expect(isLodgingTypes("hotel", ["hotel", "restaurant"])).toBe(true);
    expect(categoryOfGoogleTypes("hotel", ["hotel", "restaurant"])).toBe("other");
    expect(isLodgingTypes("cafe", ["cafe"])).toBe(false);
  });

  it("keeps the old precedence: a museum or park Google calls tourist_attraction stays museum / park", () => {
    expect(categoryOfGoogleTypes("tourist_attraction", ["tourist_attraction", "museum"])).toBe("museum");
    expect(categoryOfGoogleTypes("tourist_attraction", ["park", "tourist_attraction"])).toBe("park");
  });

  it("a hotel with a restaurant type is other + lodging", () => {
    expect(categoryOfGoogleTypes("hotel", ["restaurant", "hotel"])).toBe("other");
    expect(isLodgingTypes("hotel", ["restaurant", "hotel"])).toBe(true);
  });

  it("matches the old function wherever it did not say other", () => {
    const old = (primary: string | null, types: string[]) => {
      const all = new Set([primary, ...types]);
      for (const [c, list] of Object.entries(CATEGORY_TYPES)) if (c !== "other" && list.some((x) => all.has(x))) return c;
      return "other";
    };
    const samples: Array<[string | null, string[]]> = [
      ["tourist_attraction", ["museum"]], ["tourist_attraction", ["park", "garden"]], ["restaurant", ["tourist_attraction"]],
      ["cafe", ["bakery"]], ["church", ["place_of_worship"]], ["national_park", ["park"]], ["market", ["store"]],
      ["observation_deck", ["tourist_attraction"]], ["amusement_park", []], [null, ["art_gallery"]], ["park", ["hotel"]],
      ["monument", ["synagogue"]], ["movie_theater", ["shopping_mall"]], ["historical_landmark", ["museum", "park"]],
    ];
    for (const [p, ts] of samples) {
      const was = old(p, ts);
      if (was !== "other") expect(categoryOfGoogleTypes(p, ts)).toBe(was);
    }
  });

  it("is the one mapping the server client uses", () => {
    expect(categoryOfGooglePlace({ placeId: "p", name: "n", coordinates: { lat: 0, lng: 0 }, primaryType: "coffee_shop", types: [] })).toBe("food");
  });

  it("search_place gives the place its kind, not 'other'", async () => {
    vi.mocked(searchTextPlaces).mockResolvedValueOnce([
      { placeId: "g1", name: "Kokotel", coordinates: { lat: 12.9, lng: 100.9 }, primaryType: "hotel", types: ["hotel", "lodging"] },
      { placeId: "g2", name: "Cafe", coordinates: { lat: 12.91, lng: 100.9 }, primaryType: "coffee_shop", types: ["coffee_shop"] },
    ]);
    const { state } = await runTool("search_place", JSON.stringify({ query: "x" }), { ...EMPTY_STATE, origin: { lat: 12.9, lng: 100.9 } });
    const hotel = state.candidates.find((c) => c.placeId === "g1")!;
    expect(hotel).toMatchObject({ category: "other", lodging: true, googleType: "hotel", asked: true });
    expect(state.candidates.find((c) => c.placeId === "g2")?.category).toBe("food");
  });
});

const stop = (over: Partial<Candidate>): Candidate => ({ id: "c1", name: "Hotel", coordinates: { lat: 0, lng: 0 }, category: "other", placeId: "g", ...over });
const params = (over: object) => ({ order: { endAt: "c1" }, ...over });

describe("a destination is not a visit", () => {
  it("lodging, address or 'other' where the walk ends has no visit time", () => {
    expect(visitMinutesAt(stop({ lodging: true }), params({}))).toBe(0);
    expect(visitMinutesAt(stop({ addressLike: true }), params({}))).toBe(0);
    expect(visitMinutesAt(stop({ addressLike: true }), { order: { last: "c1" } })).toBe(0);
    expect(isDestinationStop(stop({ addressLike: true }), params({}))).toBe(true);
  });

  it("an aquarium or spa Google types as other keeps its visit time, and so does anything with an unknown type", () => {
    expect(visitMinutesAt(stop({ googleType: "aquarium" }), params({}))).toBe(30);
    expect(isDestinationStop(stop({ googleType: "spa" }), params({}))).toBe(false);
  });

  it("a hotel and a street address are destinations", () => {
    expect(isDestinationStop(stop({ lodging: true, googleType: "hotel" }), params({}))).toBe(true);
    expect(isDestinationStop(stop({ addressLike: true, googleType: "street_address" }), params({}))).toBe(true);
  });

  it("a stored candidate with no flags is not a destination", () => {
    expect(isDestinationStop(stop({}), params({}))).toBe(false);
  });

  it("the flags are set at creation and survive the 1-day expiry that drops googleType", async () => {
    vi.mocked(searchTextPlaces).mockResolvedValueOnce([
      { placeId: "h", name: "Hotel", coordinates: { lat: 1, lng: 1 }, primaryType: "hotel", types: ["hotel"] },
      { placeId: "q", name: "Aquarium", coordinates: { lat: 1, lng: 1.1 }, primaryType: "aquarium", types: ["aquarium"] },
      { placeId: "a", name: "1 Main St", coordinates: { lat: 1, lng: 1.2 }, primaryType: "street_address", types: ["street_address"] },
    ]);
    const { state } = await runTool("search_place", JSON.stringify({ query: "x" }), { ...EMPTY_STATE, origin: { lat: 1, lng: 1 } });
    const later = expireCandidates(state.candidates, Date.now() + 2 * 24 * 3600 * 1000);
    const [hotel, aquarium, address] = ["h", "q", "a"].map((id) => later.find((c) => c.placeId === id)!);
    expect(aquarium.googleType).toBeUndefined();
    for (const [c, dest] of [[hotel, true], [aquarium, false], [address, true]] as const) {
      expect(isDestinationStop(c, { order: { endAt: c.id } })).toBe(dest);
      expect(visitMinutesAt(c, { order: { endAt: c.id } })).toBe(dest ? 0 : 30);
    }
  });

  it("a loop is unchanged", () => {
    expect(visitMinutesAt(stop({ addressLike: true }), params({ endDistanceKm: 0 }))).toBe(30);
  });

  it("an attraction at the end keeps its visit time, and so does a stop that is not the end", () => {
    expect(visitMinutesAt(stop({ category: "museum" }), params({}))).toBe(60);
    expect(visitMinutesAt(stop({ id: "c2" }), params({}))).toBe(30);
    expect(visitMinutesAt(stop({}), {})).toBe(30);
  });

  it("the label says Finish / סיום", () => {
    expect(finishLabel("Kokotel", "en")).toBe("Finish: Kokotel");
    expect(finishLabel("Kokotel", "he")).toBe("סיום: Kokotel");
  });
});

describe("no stop type line is 'Other' alone", () => {
  it.each(["he", "en"] as const)("%s", (lang) => {
    const lines = [
      stopTypeLine({ category: "other" }, lang),
      stopTypeLine({ category: "other", asked: true }, lang),
      stopTypeLine({ category: "other", googleType: "hotel" }, lang),
      stopTypeLine({ category: "other", googleType: "__proto__" }, lang),
      stopTypeLine({ category: "constructor" }, lang),
    ];
    for (const line of lines) expect(line).not.toMatch(/^(אחר|Other)$/i);
    expect(lines[0]).toBe(lang === "he" ? "מקום" : "Place");
    expect(lines[1]).toBe(lang === "he" ? "ביקשת" : "You asked for this");
    expect(lines[2]).toBe(lang === "he" ? "מלון" : "Hotel");
  });

  it("the stop list shows the finish label for the destination and a type line for every stop", () => {
    const plan = {
      orderedAttractions: [
        { id: "a", name: "Wat", category: "other", avgVisitMinutes: 30, tags: {} },
        { id: "b", name: "Kokotel", category: "other", avgVisitMinutes: 0, tags: { googleType: "hotel", lodging: "1", destination: "1" } },
      ],
      droppedAttractions: [],
      segments: [{ walkingMinutes: 5, distanceMeters: 300 }, { walkingMinutes: 9, distanceMeters: 700 }],
      totalMinutes: 44,
      totalDistanceMeters: 1000,
      feasible: true,
    } as unknown as WalkPlan;
    const { container } = render(<WalkPlanResults plan={plan} error={null} lang="he" />);
    const text = container.textContent ?? "";
    expect(text).toContain("סיום: Kokotel");
    expect(text).toContain("מלון");
    expect(text).toContain("מקום");
    expect(text).not.toContain("אתר ·");
    expect(text).not.toMatch(/(^|[^א-ת])אחר([^א-ת]|$)/);
    expect(text).not.toMatch(/(^|[^0-9])0 דק׳ ביקור/);
  });
});
