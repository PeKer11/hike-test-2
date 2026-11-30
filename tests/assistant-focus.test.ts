// The walker's chosen attraction types: mapping, precedence helpers, and the server's rule when stops are picked.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordinates } from "@/lib/types";
import { activeFocus, asksOutside, cleanFocus, cleanFocusTypes, focusFromPrimary, focusFromText, focusOfPlace, focusShortLine, isGem, matchedTypes, minFocus } from "@/lib/assistant/focus";
import { ladder, START } from "./helpers/ladder";

vi.mock("server-only", () => ({}));
let router = ladder();
vi.mock("@/lib/walk/ors-route", () => ({ orsRoute: (w: Coordinates[], a: never) => router(w, a), isRouteCached: () => false, routeDetail: () => undefined, joinRouteDetail: () => {} }));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));
const searchNearbyTypes = vi.fn();
const searchTextPlaces = vi.fn(async () => []);
vi.mock("@/lib/api/google-places-client", () => ({
  searchNearbyTypes: (...a: unknown[]) => searchNearbyTypes(...(a as [])),
  searchNearbyPlaces: vi.fn(async () => []),
  searchTextPlaces: (...a: unknown[]) => searchTextPlaces(...(a as [])),
}));

const { EMPTY_STATE } = await import("@/lib/assistant/state");
const { runTool } = await import("@/lib/assistant/tools");
type State = import("@/lib/assistant/state").AssistantState;
type Candidate = import("@/lib/assistant/state").Candidate;

const at = (n: number): Coordinates => ({ lat: START.lat - (n % 2) * 0.0011, lng: START.lng + 0.002 + n * 0.0012 });
const park = (i: number): Candidate => ({ id: `c${i}`, name: `Park ${i}`, coordinates: at(i), category: "park", focus: ["nature_parks"], placeId: `p${i}` });
const shop = (i: number): Candidate => ({ id: `c${i}`, name: `Shop ${i}`, coordinates: at(i), category: "other", placeId: `p${i}` });
const stateWith = (candidates: Candidate[], strict: boolean): State => ({
  ...EMPTY_STATE,
  origin: START,
  limitsSettled: true,
  params: { focus: { types: ["nature_parks"], strict, from: "chip" } },
  candidates,
});
const pick = async (state: State, count: number) => {
  const run = await runTool("find_clean_walk", JSON.stringify({ count }), state);
  return { out: JSON.parse(run.output) as { stop_ids?: string[]; error?: string }, state: run.state };
};

beforeEach(() => {
  router = ladder();
  searchNearbyTypes.mockReset().mockResolvedValue([]);
  searchTextPlaces.mockClear();
});

describe("types and words", () => {
  it("keeps known ids once", () => {
    expect(cleanFocusTypes(["nature_parks", "casino", "nature_parks"])).toEqual(["nature_parks"]);
    expect(cleanFocus({ types: ["viewpoints"], strict: "yes" })).toEqual({ types: ["viewpoints"], strict: false, from: "words" });
    expect(focusFromPrimary([])).toBeNull();
    expect(focusFromPrimary(["casino"])).toBeUndefined();
  });

  it("maps Google's types, and leaves a dog park out", () => {
    expect(focusOfPlace({ primaryType: "dog_park", types: ["park"] })).toEqual([]);
    expect(focusOfPlace({ primaryType: "scenic_spot", types: [] })).toEqual(["viewpoints"]);
    expect(focusOfPlace({ primaryType: "museum", types: [] })).toEqual(["must_see"]);
    expect(focusOfPlace({ primaryType: null, types: [], name: "תצפית הכרמל" }, true)).toEqual(["viewpoints"]);
  });

  it("two of every three", () => {
    expect([2, 3, 4, 5, 6].map(minFocus)).toEqual([2, 2, 3, 4, 4]);
  });

  it("reads typed words for this chat only, strict only with 'only'", () => {
    expect(focusFromText("היום רק טבע")).toMatchObject({ types: ["nature_parks"], strict: true });
    expect(focusFromText("טיול עם תצפיות")).toMatchObject({ types: ["viewpoints"], strict: false });
    expect(focusFromText("יש פארק קרוב?")).toBeNull();
    expect(focusFromText("טיול בלי פארקים")).toBeNull();
    expect(focusFromText("בלי העדפות היום")).toBe("off");
    expect(asksOutside("תוסיף גם בית קפה", ["nature_parks"])).toBe(true);
    expect(asksOutside("טיול של שעה", ["nature_parks"])).toBe(false);
  });

  it("judges a gem from the rating each time", () => {
    const params = { focus: { types: ["hidden_gems" as const], strict: false, from: "chip" as const } };
    expect(matchedTypes({ category: "park", rating: 4.7, ratingCount: 60 }, params)).toEqual(["hidden_gems"]);
    expect(matchedTypes({ category: "park" }, params)).toEqual([]);
    expect(isGem({ primaryType: "restaurant", rating: 4.9, ratingCount: 40 })).toBe(false);
    expect(isGem({ rating: 4.6, ratingCount: 900 })).toBe(false);
  });

  it("a chat with only a food theme still counts as food, and 'off' wins", () => {
    expect(activeFocus({ theme: { kinds: ["market"], only: true } })).toMatchObject({ types: ["food_markets"], strict: true });
    expect(activeFocus({ theme: { kinds: ["market"], only: true }, focus: { types: [], strict: false, from: "chip", off: true } })).toBeNull();
  });

  it("says the shortfall itself", () => {
    expect(focusShortLine({ found: 1, others: 2, missing: [] }, { types: ["nature_parks"], strict: false, from: "chip" }, true)).toContain("הוספתי 2 מקומות מסוג אחר");
  });
});

describe("picking stops", () => {
  it("preferred: at least two of three stops are of the chosen type", async () => {
    const { out } = await pick(stateWith([shop(1), shop(2), shop(3), park(4), park(5), park(6)], false), 3);
    expect(out.stop_ids?.filter((id) => ["c4", "c5", "c6"].includes(id)).length).toBeGreaterThanOrEqual(2);
  });

  it("preferred with one match: the walk is filled, and the server says so", async () => {
    const { out, state } = await pick(stateWith([shop(1), shop(2), park(3)], false), 3);
    expect(out.stop_ids).toHaveLength(3);
    expect(state.focusShort).toMatchObject({ found: 1, others: 2 });
  });

  it("only: a shorter walk, never another kind", async () => {
    const { out, state } = await pick(stateWith([shop(1), shop(2), park(3)], true), 3);
    expect(out.stop_ids).toEqual(["c3"]);
    expect(state.focusShort).toMatchObject({ others: 0 });
  });

  it("a kind the walker said no to never enters", async () => {
    const state = { ...stateWith([shop(1), shop(2), park(3)], false), exclude: { categories: ["park" as const], placeIds: [] } };
    const { out } = await pick(state, 2);
    expect(out.stop_ids).not.toContain("c3");
  });

  it("a hand-picked set under the floor is refused", async () => {
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2", "c3"] }), stateWith([shop(1), shop(2), park(3), park(4)], false));
    expect(run.output).toContain("the walker prefers");
  });

  it("five types cost at most three Google searches", async () => {
    const state: State = { ...EMPTY_STATE, origin: START, limitsSettled: true, params: { focus: { types: ["must_see", "food_markets", "viewpoints", "nature_parks", "hidden_gems"], strict: false, from: "chip" } } };
    await runTool("find_theme_places", "{}", state);
    expect(searchNearbyTypes.mock.calls.length + searchTextPlaces.mock.calls.length).toBeLessThanOrEqual(3);
  });
});
