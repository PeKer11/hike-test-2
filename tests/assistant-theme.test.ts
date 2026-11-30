/**
 * A "food and markets" walk is a rule the server enforces (docs/THEMED-FOOD-MARKETS-PLAN-2026-11-30.md): the walk the
 * owner got had a square in it and never said there was no market.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));
const searchNearbyTypes = vi.fn();
const searchTextPlaces = vi.fn();
vi.mock("@/lib/api/google-places-client", () => ({
  searchNearbyTypes: (...a: unknown[]) => searchNearbyTypes(...a),
  searchTextPlaces: (...a: unknown[]) => searchTextPlaces(...a),
  searchNearbyPlaces: vi.fn(),
}));

import { stopMinutes, EMPTY_STATE, type AssistantState, type Candidate } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { asksOtherKinds, gapLine, themeFromText, themeKindOf, type WalkTheme } from "@/lib/assistant/theme";
import { runTool } from "@/lib/assistant/tools";
import { runAssistantTurn } from "@/lib/assistant/turn";

afterEach(() => vi.resetAllMocks());

const origin = { lat: 32.07, lng: 34.77 };
const ALL: WalkTheme = { kinds: ["market", "street_food", "meal", "cafe_sweets"], only: true };
const place = (id: string, primaryType: string, north = 0.003, over: Record<string, unknown> = {}) => ({
  placeId: id,
  name: id,
  coordinates: { lat: origin.lat + north, lng: origin.lng },
  primaryType,
  types: [primaryType],
  rating: 4.6,
  ratingCount: 200,
  ...over,
});
const themed = (over: Partial<AssistantState> = {}): AssistantState => ({ ...EMPTY_STATE, origin, limitsSettled: true, params: { theme: ALL }, candidates: [], ...over });
const cand = (id: string, themeKind?: Candidate["themeKind"], north = 0.003): Candidate => ({
  id,
  name: id,
  coordinates: { lat: origin.lat + north, lng: origin.lng },
  category: themeKind ? "food" : "other",
  placeId: `g-${id}`,
  ...(themeKind ? { themeKind } : {}),
});

describe("the theme in the walker's words", () => {
  it("reads the owner's message, and the theme chip, as food and markets only", () => {
    expect(themeFromText("אני רוצה אוכל טוב ושווקים. טיול מסביבי")).toEqual(ALL);
    expect(themeFromText("I want good food and markets")).toEqual(ALL);
    expect(themeFromText("רק אוכל, טיול של שעה")).toEqual({ kinds: ["street_food", "meal", "cafe_sweets"], only: true });
  });

  it("is 'include' when food comes with something else", () => {
    expect(themeFromText("טיול עם קצת אוכל")?.only).toBe(false);
    expect(themeFromText("a walk with a museum and some food")?.only).toBe(false);
  });

  it("stays out of ordinary talk", () => {
    for (const text of ["טיול רומנטי", "טיול בלי אוכל", "האם אוכל להתחיל מפה את המסלול?", "איפה יש אוכל", "a walk to the beach, no food"]) expect(themeFromText(text), text).toBeNull();
  });

  it("knows another kind was asked for, and ignores a refused one", () => {
    expect(asksOtherKinds("תוסיף גם פארק")).toBe(true);
    expect(asksOtherKinds("בלי מוזיאונים")).toBe(false);
  });
});

describe("what counts, by Google's own types", () => {
  it("never counts a square, a mall or a supermarket with שוק in its name", () => {
    expect(themeKindOf({ primaryType: "plaza", types: ["plaza", "market"], name: "כיכר" })).toBeNull();
    expect(themeKindOf({ primaryType: "shopping_mall", types: ["market"], name: "קניון" })).toBeNull();
    expect(themeKindOf({ primaryType: "supermarket", types: ["market"], name: "שוק העיר" }, true)).toBeNull();
    expect(themeKindOf({ primaryType: "tourist_attraction", types: ["tourist_attraction"], name: "כיכר" })).toBeNull();
  });

  it("takes types first, and a name only from the market name search", () => {
    expect(themeKindOf({ primaryType: "market", types: [] })).toBe("market");
    expect(themeKindOf({ primaryType: "falafel_restaurant", types: ["restaurant"] })).toBe("street_food");
    expect(themeKindOf({ primaryType: "restaurant", types: ["falafel_restaurant"] })).toBe("street_food");
    expect(themeKindOf({ primaryType: "italian_restaurant", types: [] })).toBe("meal");
    expect(themeKindOf({ primaryType: "tourist_attraction", types: [], name: "שוק הכרמל" })).toBeNull();
    expect(themeKindOf({ primaryType: "tourist_attraction", types: [], name: "שוק הכרמל" }, true)).toBe("market");
  });
});

describe("find_theme_places", () => {
  it("uses one search when a market is there, and never asks for malls", async () => {
    searchNearbyTypes.mockResolvedValue([place("m1", "market"), place("f1", "falafel_restaurant"), place("sq", "plaza")]);
    const run = await runTool("find_theme_places", "{}", themed());
    expect(searchNearbyTypes).toHaveBeenCalledTimes(1);
    const asked = searchNearbyTypes.mock.calls[0][0] as { include: string[]; excludePrimary: string[] };
    expect(asked.include).not.toContain("shopping_mall");
    expect(asked.excludePrimary).toEqual(expect.arrayContaining(["shopping_mall", "supermarket", "plaza"]));
    expect(run.state.candidates.map((c) => [c.name, c.themeKind])).toEqual([["m1", "market"], ["f1", "street_food"]]);
    expect(run.state.themeGap).toBeUndefined();
  });

  it("looks further when there is no market, and remembers the nearest one for the server's sentence", async () => {
    searchNearbyTypes.mockResolvedValueOnce([place("f1", "falafel_restaurant")]).mockResolvedValueOnce([place("far", "market", 0.05)]);
    const run = await runTool("find_theme_places", "{}", themed());
    expect(searchNearbyTypes).toHaveBeenCalledTimes(2);
    expect(searchTextPlaces).not.toHaveBeenCalled();
    expect(run.state.themeGap).toMatchObject({ noMarket: true, noFood: false, nearestMarket: { name: "far" } });
    expect(gapLine(run.state.themeGap!, true)).toContain("לא מצאתי שוק");
  });

  it("makes at most three searches, each counted by the walker's quota", async () => {
    searchNearbyTypes.mockResolvedValue([]);
    searchTextPlaces.mockResolvedValue([]);
    const take = vi.fn(async () => true);
    await runTool("find_theme_places", "{}", themed(), undefined, undefined, { take });
    expect(searchNearbyTypes).toHaveBeenCalledTimes(2);
    expect(searchTextPlaces).toHaveBeenCalledTimes(1);
    expect(take).toHaveBeenCalledTimes(3);
  });

  it("leaves out food that is closed now, and below the rating floor when there is enough above it", async () => {
    searchNearbyTypes.mockResolvedValue([
      place("m1", "market"),
      place("a", "cafe"),
      place("b", "falafel_restaurant"),
      place("c", "restaurant"),
      place("weak", "restaurant", 0.003, { rating: 3.2 }),
      place("shut", "restaurant", 0.003, { openNow: false }),
    ]);
    const run = await runTool("find_theme_places", "{}", themed());
    expect(run.state.candidates.map((c) => c.name).sort()).toEqual(["a", "b", "c", "m1"]);
  });

  it("retries once with the old type names if Google rejects a new one", async () => {
    searchNearbyTypes.mockRejectedValueOnce(new Error("Google Places request failed (400).")).mockResolvedValue([place("m1", "market")]);
    const run = await runTool("find_theme_places", "{}", themed());
    expect((searchNearbyTypes.mock.calls[1][0] as { include: string[] }).include).toEqual(["market", "bakery", "restaurant", "cafe"]);
    expect(run.state.candidates).toHaveLength(1);
  });
});

describe("the walk keeps to the theme", () => {
  const pool = () => [cand("c1"), cand("c2", "street_food", 0.004), cand("c3", "meal", 0.006)];

  it("find_clean_walk leaves the square out and makes the walk shorter instead", async () => {
    const run = await runTool("find_clean_walk", JSON.stringify({ count: 3 }), themed({ candidates: pool() }));
    // With no router in tests the sets cannot be routed, but the pool and the stop count are already decided.
    const answer = JSON.parse(run.output) as { error?: string; stop_ids?: string[]; tried?: number; fewer_than_asked?: string };
    if (answer.stop_ids) {
      expect(answer.stop_ids.sort()).toEqual(["c2", "c3"]);
      expect(answer.fewer_than_asked).toBeTruthy();
    } else expect(answer.tried).toBe(1); // one possible set: the two food places, never the square
  });

  it("build_walk refuses a stop outside the theme and names it", async () => {
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), themed({ candidates: pool() }));
    expect(run.action).toBeUndefined();
    expect(run.output).toContain("c1");
    expect(run.output).toContain("themed walk");
  });

  it("build_walk refuses two sit-down meals", async () => {
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ["c3", "c4"] }), themed({ candidates: [cand("c3", "meal"), cand("c4", "meal", 0.005)] }));
    expect(run.action).toBeUndefined();
    expect(run.output).toContain("two sit-down meals");
  });

  it("with 'include', another kind the walker named may join a themed stop; unasked it stays under two of two", async () => {
    const include = themed({ params: { theme: { ...ALL, only: false } }, candidates: pool() });
    const asked = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), { ...include, otherAsked: true });
    expect(asked.action).toMatchObject({ type: "build" });
    const unasked = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), themed({ params: { theme: { ...ALL, only: false } }, candidates: pool() }));
    expect(unasked.output).toContain("the walker prefers");
  });

  it("clear [theme] drops the rule", async () => {
    const run = await runTool("set_walk_params", JSON.stringify({ clear: ["theme"] }), themed());
    expect(run.state.params.theme).toBeUndefined();
  });

  it("counts a tasting as 15 minutes on a themed walk only", () => {
    expect(stopMinutes(cand("x", "street_food"), { theme: ALL })).toBe(15);
    expect(stopMinutes(cand("x", "street_food"), {})).toBe(45);
  });

  it("is stored, with unknown kinds dropped", () => {
    const s = asState({ params: { theme: { kinds: ["market", "casino"], only: true } }, candidates: [{ ...cand("c1"), themeKind: "casino" }] });
    expect(s.params.theme).toEqual({ kinds: ["market"], only: true });
    expect(s.candidates[0].themeKind).toBeUndefined();
  });
});

describe("the reply", () => {
  it("starts with the server's sentence about the missing market, whatever the model wrote", async () => {
    searchNearbyTypes.mockResolvedValueOnce([place("f1", "falafel_restaurant")]).mockResolvedValue([]);
    searchTextPlaces.mockResolvedValue([]);
    const answers = [
      { content: "", toolCalls: [{ id: "t1", type: "function", function: { name: "find_theme_places", arguments: "{}" } }], inTok: 1, outTok: 1 },
      { content: "מצאתי פלאפל.", toolCalls: [], inTok: 1, outTok: 1 },
    ];
    const call = vi.fn(async () => answers.shift()!);
    const turn = await runAssistantTurn(
      { summary: null, history: [{ role: "user", content: "אני רוצה אוכל טוב ושווקים. טיול מסביבי" }], state: themed(), choice: { provider: "openai", model: "gpt-5.6-sol" } as never },
      { call: call as never },
    );
    expect(turn.reply.startsWith("לא מצאתי שוק")).toBe(true);
    expect(turn.reply).toContain("מצאתי פלאפל.");
  });
});
