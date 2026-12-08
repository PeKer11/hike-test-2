import { describe, expect, it } from "vitest";

import { companionCopy, companionText, questionKey } from "@/lib/walk/companion-copy";
import { resolveOperator } from "@/lib/walk/companion/operator-map";
import {
  ADD_OPTION_CLOSE_SHARE,
  buildCandidates,
  pickAddOptions,
  pickAddPlace,
  questionCard,
  type TickInput,
} from "@/lib/walk/companion/companion-glue";
import { paceCandidate } from "@/lib/walk/companion/producers/pace";
import { sunsetCandidate } from "@/lib/walk/companion/producers/sunset";
import { sunsetMs } from "@/lib/walk/companion/sun";
import { checkComfort, readStreetPrefs } from "@/lib/walk/route-comfort-client";
import type { Coordinates } from "@/lib/types";
import { at, item } from "./helpers/discovery";

const MIN = 60_000;
const TLV = { lat: 32.0853, lng: 34.7818 };
const T0 = Date.UTC(2026, 5, 21, 10, 0, 0);
const sunset = sunsetMs(T0, TLV.lat, TLV.lng)!;
const NOW = sunset - 40 * MIN;

const stop = (id: string, category: "park" | "food" | "viewpoint" | "museum", arriveMin: number, over = {}) => ({
  id,
  name: id.toUpperCase(),
  category,
  dayOnly: category === "park" || category === "viewpoint",
  arriveMin,
  savedM: 100,
  ...over,
});

describe("the sunset question names what it drops", () => {
  it("drops the day-only stops reached after sunset, several at once, and says so in he + en", () => {
    const c = sunsetCandidate({
      nowMs: NOW,
      position: TLV,
      remainingWalkMin: 70,
      dropStopId: "cafe",
      remainingStopCount: 4,
      remainingStops: [stop("cafe", "food", 20), stop("park", "park", 50), stop("view", "viewpoint", 60), stop("dinner", "food", 70)],
    })!;
    const shorten = c.answers.find((a) => a.id === "shorten")!;
    expect(shorten.operator).toEqual({ op: "shorten", dropStopIds: ["park", "view"] });
    expect(c.context.stop).toBe("PARK +1");
    expect(questionKey("sunset", c.context)).toBe("q.sunset.drop");
    expect(companionText("en", "q.sunset.drop", c.context)).toBe("Sunset in 40 min. Skip PARK +1? It will be dark when we get there.");
    expect(companionText("he", "q.sunset.drop", c.context)).toContain("לוותר על PARK +1");
    expect(companionText("he", "q.sunset.drop", c.context)).toContain("כשנגיע כבר יהיה חושך");
  });

  it("one stop is named without a count; a pinned stop and a lone stop are never offered", () => {
    const one = sunsetCandidate({
      nowMs: NOW, position: TLV, remainingWalkMin: 70, remainingStops: [stop("cafe", "food", 20), stop("park", "park", 50)],
    })!;
    expect(one.context.stop).toBe("PARK");
    const pinned = sunsetCandidate({
      nowMs: NOW, position: TLV, remainingWalkMin: 70, dropStopId: "cafe",
      remainingStops: [stop("cafe", "food", 20), stop("park", "park", 50, { pinned: true })],
    })!;
    expect(pinned.answers[0].operator).toEqual({ op: "shorten", dropStopIds: ["cafe"], capMin: 40 });
    const lone = sunsetCandidate({ nowMs: NOW, position: TLV, remainingWalkMin: 70, remainingStops: [stop("park", "park", 50)] })!;
    expect(lone.answers[0].operator).toEqual({ op: "shorten", dropStopIds: undefined, capMin: 40 });
  });

  it("with no daylight stop after sunset it is today's question: the last stop, capped at sunset", () => {
    const c = sunsetCandidate({
      nowMs: NOW, position: TLV, remainingWalkMin: 70, dropStopId: "dinner", remainingStopCount: 2,
      remainingStops: [stop("park", "park", 10), stop("dinner", "food", 60)],
    })!;
    expect(c.answers[0].operator).toEqual({ op: "shorten", dropStopIds: ["dinner"], capMin: 40 });
    expect(questionKey("sunset", c.context)).toBe("q.sunset");
  });

  it("the park is dropped by the companion's tick too (glue)", () => {
    const tick: TickInput = {
      nowMs: NOW, position: TLV, environment: "urban", speedMpm: 80, remainingWalkMin: 70,
      remainingStops: [stop("cafe", "food", 20), stop("park", "park", 50)],
      pace: null, addPlace: null, conditions: null, amenities: [], walkerAlongM: null, green: null,
    };
    const c = buildCandidates(tick).find((x) => x.kind === "sunset")!;
    expect(c.answers[0].operator).toMatchObject({ op: "shorten", dropStopIds: ["park"] });
  });
});

describe("the new answer: continue, avoid alleys", () => {
  it("is on the sunset question with the same selection, in he + en, and resolves to the lit rebuild", () => {
    const c = sunsetCandidate({
      nowMs: NOW, position: TLV, remainingWalkMin: 70,
      remainingStops: [stop("cafe", "food", 20), stop("park", "park", 50)],
    })!;
    const lit = c.answers.find((a) => a.id === "lit")!;
    expect(lit.operator).toEqual({ op: "lit-streets", dropStopIds: ["park"] });
    expect(resolveOperator(lit.operator)).toEqual({ run: "lit-streets-rebuild", dropStopIds: ["park"] });
    expect(questionCard(c, "en", 1).answers.map((a) => a.label)).toContain("Continue, avoid alleys");
    expect(questionCard(c, "he", 1).answers.map((a) => a.label)).toContain("להמשיך ולעקוף סמטאות");
    expect(c.answers.length).toBe(3);
  });

  it("with nothing to drop it still rebuilds from here (no stops dropped)", () => {
    const c = sunsetCandidate({ nowMs: NOW, position: TLV, remainingWalkMin: 70 })!;
    expect(resolveOperator(c.answers.find((a) => a.id === "lit")!.operator)).toEqual({ run: "lit-streets-rebuild", dropStopIds: [] });
  });

  it("is not offered with no stop ahead: an empty list would make the planner look for new ones", () => {
    const c = sunsetCandidate({ nowMs: NOW, position: TLV, remainingWalkMin: 70, remainingStops: [] })!;
    expect(c.answers.map((a) => a.id)).toEqual(["shorten", "continue"]);
  });

  it("promises only what the check reads: alleys, never street lights", () => {
    expect(companionCopy.en["answer.lit"]).not.toMatch(/\blit\b|light/i);
    expect(companionCopy.he["answer.lit"]).not.toMatch(/מואר/);
  });

  it("all day-only: the first stays", () => {
    const c = sunsetCandidate({
      nowMs: NOW, position: TLV, remainingWalkMin: 70,
      remainingStops: [stop("park", "park", 50), stop("view", "viewpoint", 60)],
    })!;
    expect(c.answers.find((a) => a.id === "lit")!.operator).toEqual({ op: "lit-streets", dropStopIds: ["view"] });
  });
});

describe("the lit-street check with the night forced", () => {
  const plan = { orderedAttractions: [{ id: "a", coordinates: at(0, 400) }], totalMinutes: 30, segments: [], totalDistanceMeters: 800 } as never;
  const geometry: Coordinates[] = [at(0, 0), at(0, 400), at(0, 800)];
  const run = async (forceNight?: boolean) => {
    let body: { night?: boolean } = {};
    const fetchFn = (async (_u: string, init: { body: string }) => {
      body = JSON.parse(init.body);
      return { ok: true, json: async () => ({ routeM: 800, backWayM: 0, share: 0, runs: 0, strictM: 0 }) };
    }) as unknown as typeof fetch;
    await checkComfort({
      plan, geometry, prefs: { ...readStreetPrefs({ getItem: () => null }) }, availableMinutes: 60, paceMinPerKm: 12,
      nowMs: Date.UTC(2026, 5, 21, 10), fetchFn, ...(forceNight ? { forceNight } : {}),
    });
    return body.night;
  };
  it("midday it is a day check; forced, it asks for night", async () => {
    expect(await run()).toBe(false);
    expect(await run(true)).toBe(true);
  });
});

describe("pace-slow drops by taste", () => {
  const base: TickInput = {
    nowMs: T0, position: TLV, environment: "urban", speedMpm: 80, remainingWalkMin: 60,
    remainingStops: [],
    pace: { advice: "slow", currentPaceMinPerKm: 16, plannedPaceMinPerKm: 12, spareMin: -15 },
    addPlace: null, conditions: null, amenities: [], walkerAlongM: null, green: null,
  };
  const slowDrop = (t: TickInput) => buildCandidates(t).find((c) => c.kind === "pace-slow")!.answers.find((a) => a.id === "shorten")!.operator;

  it("a stop the walker does not like goes, not the last one", () => {
    const stops = [stop("shop", "museum", 10, { category: "shopping", savedM: 300 }), stop("art", "museum", 20, { savedM: 900 }), stop("cafe", "food", 30, { savedM: 500 })];
    expect(slowDrop({ ...base, remainingStops: stops })).toEqual({ op: "shorten", dropStopIds: ["art"] });
    expect(slowDrop({ ...base, remainingStops: stops, preferredCategories: ["museum", "food"] })).toEqual({ op: "shorten", dropStopIds: ["shop"] });
  });

  it("never the pinned one; with stops of no known kind it is today's last unpinned stop", () => {
    const pinned = [stop("a", "food", 10, { pinned: true, savedM: 900 }), stop("b", "museum", 20, { savedM: 100 })];
    expect(slowDrop({ ...base, remainingStops: pinned })).toEqual({ op: "shorten", dropStopIds: ["b"] });
    const plain = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
    expect(slowDrop({ ...base, remainingStops: plain })).toEqual({ op: "shorten", dropStopIds: ["b"] });
  });
});

describe("pickAddOptions", () => {
  const frame = { alongM: 100, lateralM: 40, side: "left" as const, segIdx: 0 };
  const args = { speedMpm: 80, remainingWalkMin: 60, environment: "urban" as const };
  const mk = (id: string, category: "food" | "park" | "museum" | "viewpoint", score: number, over = {}) =>
    item(id, at(40, 100), { frame, detourMin: 2, score, category, ...over });
  // 22:00 in Israel in June: after dark. 10:00 UTC the same day: daylight.
  const day = { ms: Date.UTC(2026, 5, 21, 9, 0), position: TLV };
  const night = { ms: Date.UTC(2026, 5, 21, 21, 0), position: TLV };

  it("a lone best place is one option; a close second and third make 2-3; a far one does not", () => {
    const best = mk("a", "food", 10);
    expect(pickAddOptions([best, mk("b", "museum", 9), mk("c", "food", 5)], args).map((o) => o.id)).toEqual(["a", "b"]);
    expect(pickAddOptions([best, mk("b", "museum", 9), mk("c", "food", 9.5), mk("d", "food", 9.2)], args).map((o) => o.id)).toEqual(["a", "c", "d"]);
    expect(pickAddOptions([best, mk("c", "food", 8)], args).map((o) => o.id)).toEqual(["a"]);
    expect(ADD_OPTION_CLOSE_SHARE).toBe(0.15);
  });

  it("each option carries its cost: the detour plus the visit", () => {
    const [o] = pickAddOptions([mk("a", "food", 10)], args);
    expect(o.costMin).toBe(12);
    expect(o.category).toBe("food");
  });

  it("after dark a day-only place is never offered; by day it is", () => {
    const park = mk("park", "park", 9);
    const cafe = mk("cafe", "food", 1);
    expect(pickAddPlace([park, cafe], { ...args, now: night })?.id).toBe("cafe");
    expect(pickAddPlace([park], { ...args, now: night })).toBeNull();
    expect(pickAddPlace([park, cafe], { ...args, now: day })?.id).toBe("park");
  });

  it("a place known to be closed is never offered", () => {
    const closed = mk("closed", "food", 9, { tags: { open_now: "no" } });
    const open = mk("open", "food", 1);
    expect(pickAddPlace([closed, open], args)?.id).toBe("open");
    expect(pickAddPlace([closed], args)).toBeNull();
  });

  it("rain leans to indoor kinds, unless there are none", () => {
    const park = mk("park", "park", 9);
    const museum = mk("museum", "museum", 1);
    expect(pickAddPlace([park, museum], { ...args, precipProbabilityPct: 80 })?.id).toBe("museum");
    expect(pickAddPlace([park, museum], { ...args, precipProbabilityPct: 10 })?.id).toBe("park");
    expect(pickAddPlace([park], { ...args, precipProbabilityPct: 80 })?.id).toBe("park");
  });

  it("a kind already on the rest of the walk is left out, unless nothing else is left", () => {
    const cafe = mk("cafe", "food", 9);
    const park = mk("park", "park", 1);
    expect(pickAddPlace([cafe, park], { ...args, avoidCategories: ["food"] })?.id).toBe("park");
    expect(pickAddPlace([cafe], { ...args, avoidCategories: ["food"] })?.id).toBe("cafe");
  });
});

describe("the fast question with options", () => {
  const offers = [
    { id: "a", name: "Cafe A", detourMin: 2, costMin: 12, category: "food" as const },
    { id: "b", name: "Museum B", detourMin: 3, costMin: 33, category: "museum" as const },
  ];
  const input = {
    advice: "fast" as const, currentPaceMinPerKm: 9, plannedPaceMinPerKm: 12, remainingPlannedMin: 60, spareMin: 20,
    remainingStops: [], nowMs: 0,
  };
  it("one place keeps today's question (it names the place)", () => {
    const c = paceCandidate({ ...input, addPlace: offers[0] })!;
    expect(c.answers.map((a) => a.id)).toEqual(["add", "lengthen", "finish-early"]);
    expect(questionKey("pace-fast", c.context)).toBe("q.pace-fast");
    expect(c.context).toMatchObject({ place: "Cafe A", d: 12 });
  });
  it("close places: one answer each, named, the first is the best; lengthen and finish stay", () => {
    const c = paceCandidate({ ...input, addPlace: offers[0], addMore: [offers[1]] })!;
    expect(c.answers.map((a) => a.id)).toEqual(["add", "add2", "lengthen", "finish-early"]);
    expect(c.answers[0].operator).toEqual({ op: "add-place", placeId: "a" });
    expect(c.answers[1].operator).toEqual({ op: "add-place", placeId: "b" });
    const card = questionCard(c, "en", 1);
    expect(card.title).toBe("You're ahead of time. Add a stop?");
    expect(card.answers.map((a) => a.label).slice(0, 2)).toEqual(["Cafe A · food · +12 min", "Museum B · museum · +33 min"]);
    const he = questionCard(c, "he", 1);
    expect(he.answers[1].label).toContain("Museum B");
    expect(he.answers[1].label).toContain("מוזיאון");
    expect(he.answers[1].label).toContain("33");
    expect(Object.keys(companionCopy.he)).toEqual(expect.arrayContaining(["answer.option1", "answer.option2", "answer.option3", "answer.addNamed", "answer.lit", "q.sunset.drop", "q.pace-fast.options"]));
  });
});
