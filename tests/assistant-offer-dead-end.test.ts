/**
 * The phone bug of 2026-11-30: "start now anyway" ended in "I couldn't build what you picked", with the reason and
 * the other ways thrown away. A themed walk assumes it starts now, and a tap never dead-ends.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordinates } from "@/lib/types";
import { FALAFEL, GAN_MEIR, ladder, START } from "./helpers/ladder";

vi.mock("server-only", () => ({}));
let router = ladder();
vi.mock("@/lib/walk/ors-route", () => ({ orsRoute: (w: Coordinates[], avoid: never) => router(w, avoid), isRouteCached: () => false, routeDetail: () => undefined }));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));
const searchNearbyTypes = vi.fn();
vi.mock("@/lib/api/google-places-client", () => ({
  searchNearbyTypes: (...a: unknown[]) => searchNearbyTypes(...a),
  searchTextPlaces: vi.fn(async () => []),
  searchNearbyPlaces: vi.fn(async () => []),
}));

import { isHandoff, runOfferTurn } from "@/lib/assistant/offer-turn";
import type { Offer } from "@/lib/assistant/offers";
import { EMPTY_STATE, type AssistantState, type Candidate } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { focusFromPrimary } from "@/lib/assistant/focus";
import { themeFromText, type WalkTheme } from "@/lib/assistant/theme";
import { runTool } from "@/lib/assistant/tools";
import type { WeeklyHours } from "@/lib/walk/opening-hours";

const ALL: WalkTheme = { kinds: ["market", "street_food", "meal", "cafe_sweets"], only: true };
/** Sunday 20:30 UTC. */
const EVENING = Date.parse("2026-11-29T20:30:00Z");
const between = (from: number, to: number): WeeklyHours => ({ utcOffsetMin: 0, periods: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ open: { day, minute: from * 60 }, close: { day, minute: to * 60 } })) });
const OPEN_LATE = between(8, 23);
const SHUT = between(8, 18);
const food = (id: string, name: string, coordinates: Coordinates, hours: WeeklyHours = OPEN_LATE): Candidate => ({ id, name, coordinates, category: "food", themeKind: "street_food", placeId: `g-${id}`, hours });
const themed = (candidates: Candidate[], params: AssistantState["params"] = {}): AssistantState => ({ ...EMPTY_STATE, origin: START, limitsSettled: true, params: { theme: ALL, timeZone: "UTC", noLoop: true, ...params }, candidates });
const MID = { lat: START.lat, lng: START.lng + 4 * 0.0016 };
const run = async (name: string, args: unknown, state: AssistantState) => {
  const r = await runTool(name, JSON.stringify(args), state);
  return { r, out: JSON.parse(r.output) };
};
const tapNow = (stopIds: string[], set: Offer["options"][number]["set"] = { startNow: true }): Offer => ({ origin: START, options: [{ label: "לצאת עכשיו בכל זאת", stopIds, walkKm: 2, totalMin: 60, set }] });

beforeEach(() => {
  router = ladder();
  searchNearbyTypes.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(EVENING);
});
afterEach(() => vi.useRealTimers());

describe("a themed walk with no start time starts now", () => {
  it("judges opening hours on now, says so, and never says the start is unknown", async () => {
    const { out } = await run("estimate_walk", { stop_ids: ["c1"] }, themed([food("c1", "פלאפל", GAN_MEIR)]));
    const hours = out.verdict.rules.find((r: { rule: string }) => r.rule === "open_hours");
    expect(hours).toMatchObject({ status: "met" });
    expect(hours.detail).toContain("assuming the walk starts now");
    expect(out.verdict.start_assumed).toBe("now");
    expect(JSON.stringify(out)).not.toContain("start time is not known");
  });

  it("without a theme the model never reads 'hours not checked'", async () => {
    const s = themed([food("c1", "פלאפל", GAN_MEIR)], { theme: undefined });
    const { out } = await run("estimate_walk", { stop_ids: ["c1"] }, s);
    expect(out.verdict.rules.some((r: { rule: string }) => r.rule === "open_hours")).toBe(false);
    expect(out.verdict.start_assumed).toBeUndefined();
  });

  it("find_clean_walk takes only places open on arrival, and gets shorter rather than use a closed one", async () => {
    const s = themed([food("c1", "פתוח", GAN_MEIR), food("c2", "סגור", FALAFEL, SHUT), food("c3", "פתוח ב", MID)]);
    const { out } = await run("find_clean_walk", { count: 3 }, s);
    expect(out.stop_ids.sort()).toEqual(["c1", "c3"]);
    expect(out.fewer_than_asked).toBeTruthy();
  });

  it("searches the theme itself when the model never did", async () => {
    searchNearbyTypes.mockResolvedValue([{ placeId: "p1", name: "פלאפל", coordinates: GAN_MEIR, primaryType: "falafel_restaurant", types: ["falafel_restaurant"], rating: 4.6, ratingCount: 100, openNow: true }]);
    const { r } = await run("find_clean_walk", { count: 2 }, themed([]));
    expect(searchNearbyTypes).toHaveBeenCalled();
    expect(r.state.candidates.map((c) => c.themeKind)).toEqual(["street_food"]);
  });
});

describe("a tapped option never dead-ends", () => {
  it("a place that closed: the reply says which and when, and offers other ways", async () => {
    const state: AssistantState = { ...themed([food("c1", "פתוח", GAN_MEIR), food("c2", "הסגור", FALAFEL, SHUT)]), offer: tapNow(["c1", "c2"]) };
    const r = await runOfferTurn({ state, message: "לצאת עכשיו בכל זאת" });
    if (!r || isHandoff(r)) throw new Error("expected a server reply");
    expect(r.reply).toContain("הסגור סגור בשעת ההגעה");
    expect(r.reply).not.toContain("לא הצלחתי לבנות");
    expect(r.choices).toContain("בלי הסגור (" + r.state.offer!.options[0].walkKm.toFixed(1).replace(/\.0$/, "") + " ק״מ)");
    expect(r.billedMicros).toBe(0);
    expect(r.state.params.startAt).toBe(EVENING);
  });

  it("with nothing to offer, the model plans again, and the failed tap keeps the walker's rules", async () => {
    const off: Candidate = { id: "c2", name: "כיכר", coordinates: FALAFEL, category: "other", placeId: "g-c2" };
    const state: AssistantState = { ...themed([food("c1", "פתוח", GAN_MEIR), off], { noRepeat: true }), offer: tapNow(["c1", "c2"], { startNow: true, drop: ["noRepeat"] }) };
    const r = await runOfferTurn({ state, message: "לצאת עכשיו בכל זאת" });
    if (!r || !isHandoff(r)) throw new Error("expected a handoff");
    expect(r.handoff.note).toContain("theme");
    // The note joins the instructions: a place name must never be in it.
    expect(r.handoff.note).not.toContain("כיכר");
    expect(r.handoff.state.params.noRepeat).toBe(true);
    expect(r.handoff.state.params.startAt).toBe(EVENING);
  });

  it("estimate_walk refuses stops that could never be built, before they become an offer", async () => {
    const off: Candidate = { id: "c2", name: "כיכר", coordinates: FALAFEL, category: "other", placeId: "g-c2" };
    const { r, out } = await run("estimate_walk", { stop_ids: ["c1", "c2"] }, themed([food("c1", "פתוח", GAN_MEIR), off]));
    expect(out.error).toContain("themed walk");
    expect(r.offerDraft).toBeUndefined();
  });
});

describe("stored places", () => {
  const many = Array.from({ length: 70 }, (_, i) => food(`c${i + 1}`, `m${i + 1}`, GAN_MEIR));

  it("keeps the newest 60 and every older one an offer or the walk names", () => {
    const stored = asState({ ...themed(many), chosen: ["c2"], offer: tapNow(["c5", "c70"]) });
    const ids = stored.candidates.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["c2", "c5", "c11", "c70"]));
    expect(ids).not.toContain("c1");
    expect(ids).toHaveLength(62);
  });

  it("never gives a new place an id that is in use", async () => {
    searchNearbyTypes.mockResolvedValue([{ placeId: "new", name: "חדש", coordinates: GAN_MEIR, primaryType: "cafe", types: ["cafe"], rating: 4.6, ratingCount: 100 }]);
    const r = await runTool("find_theme_places", "{}", themed([food("c70", "ישן", FALAFEL)]));
    expect(r.state.candidates.map((c) => c.id)).toEqual(["c70", "c71"]);
  });
});

describe("the main attraction type as data", () => {
  it("reads the button's ids, and nothing else", () => {
    expect(focusFromPrimary(["food_markets"])).toEqual(["food_markets"]);
    expect(focusFromPrimary([])).toBeNull();
    for (const raw of [undefined, "food_markets", ["casino"], ["__proto__"]]) expect(focusFromPrimary(raw)).toBeUndefined();
  });

  it("reads the owner's chip joined with their own words", () => {
    expect(themeFromText("אני רוצה אוכל טוב ושווקים. תביא טיול בסביבה כיפי")).toEqual(ALL);
  });

  it("set_theme sets a checked theme while planning, and refuses mid-walk and unknown kinds", async () => {
    const plain = themed([], { theme: undefined });
    expect((await run("set_theme", { kinds: ["market"], only: true }, plain)).r.state.params.theme).toEqual({ kinds: ["market"], only: true });
    expect((await run("set_theme", { kinds: ["casino"], only: true }, plain)).out.error).toBeTruthy();
    expect((await run("set_theme", { kinds: ["market"], only: true }, { ...plain, loopHome: START })).r.state.params.theme).toBeUndefined();
  });
});

describe("weather on a themed walk", () => {
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16);
  const forecast = () => {
    const time = Array.from({ length: 72 }, (_, i) => iso(EVENING + i * 3_600_000));
    const zeros = time.map(() => 0);
    return new Response(JSON.stringify({
      hourly: { time, apparent_temperature: time.map(() => 20), precipitation_probability: zeros, precipitation: zeros, wind_gusts_10m: zeros, weather_code: zeros },
      daily: { time: ["2026-11-29", "2026-11-30", "2026-12-01"], sunrise: ["2026-11-29T06:00", "2026-11-30T06:00", "2026-12-01T06:00"], sunset: ["2026-11-29T16:40", "2026-11-30T16:40", "2026-12-01T16:40"] },
    }));
  };
  const check = async (state: AssistantState) => {
    vi.stubGlobal("fetch", vi.fn(async () => forecast()));
    const res = await run("check_weather", { duration_minutes: 90 }, state);
    vi.unstubAllGlobals();
    return res;
  };

  it("darkness alone proposes no other start", async () => {
    const { r, out } = await check(themed([]));
    expect(out.endsAfterDark).toBe(true);
    expect(out.recommendation).toBeUndefined();
    expect(r.offerDraft).toBeUndefined();
  });

  it("a walk with no theme still proposes one", async () => {
    const { out } = await check(themed([], { theme: undefined }));
    expect(out.recommendation).toBeDefined();
  });
});

describe("B2: every 'start later?' chip is judged under its own clock before it is shown", () => {
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16);
  const forecast = () => {
    const time = Array.from({ length: 72 }, (_, i) => iso(EVENING + i * 3_600_000));
    const zeros = time.map(() => 0);
    return new Response(JSON.stringify({
      hourly: { time, apparent_temperature: time.map(() => 20), precipitation_probability: zeros, precipitation: zeros, wind_gusts_10m: zeros, weather_code: zeros },
      daily: { time: ["2026-11-29", "2026-11-30", "2026-12-01"], sunrise: ["2026-11-29T06:00", "2026-11-30T06:00", "2026-12-01T06:00"], sunset: ["2026-11-29T16:40", "2026-11-30T16:40", "2026-12-01T16:40"] },
    }));
  };
  const verdict = { walkKm: 1, walkMin: 12, visitMin: 30, totalMin: 42, rules: [], broken: false, ok: true } as never;
  const withCheck = (hours: WeeklyHours): AssistantState => ({
    ...themed([food("c1", "פלאפל", GAN_MEIR, hours)], { theme: undefined }),
    chosen: ["c1"],
    checks: [{ key: "k", verdict, orderIds: ["c1"], geometry: [START, GAN_MEIR, START] }],
  });
  const weather = async (state: AssistantState) => {
    vi.stubGlobal("fetch", vi.fn(async () => forecast()));
    const res = await run("check_weather", { duration_minutes: 90 }, state);
    vi.unstubAllGlobals();
    return res;
  };

  it("a place open all day: both chips are offered", async () => {
    const { r } = await weather(withCheck(between(0, 24)));
    expect(r.offerDraft?.options.map((o) => o.what.kind).sort()).toEqual(["startAt", "startNow"]);
  });
  it("a place closed now but open at the later start: 'start now' is not offered (it would be refused on tap)", async () => {
    const { r } = await weather(withCheck(between(6, 18)));
    expect(r.offerDraft?.options.map((o) => o.what.kind)).toEqual(["startAt"]);
  });
  it("a place closed at the later start: no 'start later' proposal at all, for a walk with no theme too", async () => {
    const { r, out } = await weather(withCheck(between(19, 23)));
    expect(r.offerDraft).toBeUndefined();
    expect(out.recommendation).toBeUndefined();
  });
});
