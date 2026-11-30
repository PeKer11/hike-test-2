import { describe, expect, it } from "vitest";

import type { Attraction, WalkPlan } from "@/lib/types";
import { proposalLines, violationButtons, violationText, type ProposalPreview } from "@/lib/walk/chat/proposal";
import { applyOps, seedPlanState } from "@/lib/walk/plan-state";
import { budgetRepair, validatePlan } from "@/lib/walk/plan-validator";
import { FALAFEL, GAN_MEIR, SOUTH, START, ladder } from "./helpers/ladder";

const at = (id: string, lat: number, category: Attraction["category"] = "museum", score?: number): Attraction => ({
  id,
  name: id.toUpperCase(),
  coordinates: { lat, lng: 34.78 },
  category,
  avgVisitMinutes: 10,
  tags: {},
  ...(score !== undefined ? { score } : {}),
});
const origin = { lat: 32.08, lng: 34.78 };
const T0 = 5_000_000;
const A = at("a", 32.09, "museum", 0.9);
const B = at("b", 32.1, "museum", 0.4);
const plan = (stops: Attraction[], over: Partial<WalkPlan> & { routeQuality?: { closesLoop: boolean } } = {}) => ({
  orderedAttractions: stops,
  segments: [],
  totalDistanceMeters: 2000,
  totalMinutes: 25,
  feasible: true,
  droppedAttractions: [],
  geometry: [origin, { lat: 32.1, lng: 34.78 }],
  ...over,
});
const state = (ops: Parameters<typeof applyOps>[1] = []) => applyOps(seedPlanState({ orderedAttractions: [A, B] }, { origin }, T0), ops, T0).state;

describe("validatePlan", () => {
  it("passes a walk with no stated limits", () => {
    expect(validatePlan(plan([A, B], { totalMinutes: 300 }), state(), T0)).toEqual([]);
  });

  it("a walk over the stated time (2 min of slack) is a budget violation, counted from when it was said", () => {
    const s = state([{ op: "set_budget", minutes: 30 }]);
    expect(validatePlan(plan([A, B], { totalMinutes: 32 }), s, T0)).toEqual([]);
    expect(validatePlan(plan([A, B], { totalMinutes: 69 }), s, T0)).toEqual([{ kind: "budget", planMin: 69, limitMin: 30 }]);
    expect(validatePlan(plan([A, B], { totalMinutes: 25 }), s, T0 + 10 * 60_000)).toEqual([{ kind: "budget", planMin: 25, limitMin: 20 }]);
  });

  it("a loop must end within 150 m of the start, judged on the line itself and not on the server's word", () => {
    const s = state([{ op: "set_loop", on: true }]);
    expect(validatePlan(plan([A, B], { routeQuality: { closesLoop: true } }), s, T0).map((v) => v.kind)).toEqual(["loop"]);
    const round = [origin, { lat: 32.1, lng: 34.78 }, { lat: 32.1, lng: 34.79 }, { lat: 32.08, lng: 34.79 }, { lat: 32.0805, lng: 34.78 }];
    expect(validatePlan(plan([A, B], { geometry: round, routeQuality: { closesLoop: false } }), s, T0)).toEqual([]);
  });

  it("a loop that comes home along the same street is a retrace, unless the walker said retracing is fine", async () => {
    const line = await ladder()([START, GAN_MEIR, FALAFEL, START]);
    const s = applyOps(seedPlanState({ orderedAttractions: [A, B] }, { origin: START }, T0), [{ op: "set_loop", on: true }], T0).state;
    const out = validatePlan(plan([A, B], { geometry: line }), s, T0);
    expect(out.map((v) => v.kind)).toEqual(["retrace"]);
    expect(violationText(out, "he")).toMatch(/^לא מצאתי דרך חזרה בלי ללכת שוב \d\.\d ק״מ באותו רחוב\.$/);
    expect(violationButtons({ status: "violates", violations: out, planMin: 25 }, "he")).toEqual({ drop: null, over: "לאשר בכל זאת", retry: null });
    expect(validatePlan(plan([A, B], { geometry: line }), applyOps(s, [{ op: "relax", what: "no_repeat" }], T0).state, T0)).toEqual([]);
  });

  it("mid-walk, a line that starts 600 m away and ends at the start is a closed loop", async () => {
    const line = await ladder()([FALAFEL, { lat: SOUTH, lng: 34.9556 }, { lat: SOUTH, lng: 34.946 }, START]);
    const s = applyOps(seedPlanState({ orderedAttractions: [A, B] }, { origin: START }, T0), [{ op: "set_loop", on: true }], T0).state;
    expect(validatePlan(plan([A, B], { geometry: line, routeQuality: { closesLoop: false } }), s, T0)).toEqual([]);
  });

  it("a new stop of a kind the walker said no to is a violation; one already on the walk is not", () => {
    const s = state([{ op: "exclude_category", category: "park" }]);
    const garden = at("g", 32.11, "park");
    expect(validatePlan(plan([A, B, garden]), s, T0)).toEqual([{ kind: "excluded_category", stop: "G", category: "park" }]);
    expect(validatePlan(plan([A, B]), state([{ op: "exclude_category", category: "museum" }]), T0)).toEqual([]);
  });

  it("an excluded place and a lost keep are violations; a keep the walker skipped or visited is not", () => {
    const kiosk = { name: "Kiosk", coordinates: { lat: 32.12, lng: 34.78 } };
    const s = state([{ op: "add", place: kiosk }]);
    const keptId = s.hard.keepIds[0];
    expect(validatePlan(plan([A, B]), s, T0)).toEqual([{ kind: "missing_keep", stop: "Kiosk" }]);
    expect(validatePlan(plan([A, B]), s, T0, { droppedIds: [keptId] })).toEqual([]);
    const banned = state([{ op: "exclude_place", stopNo: 2 }]);
    expect(validatePlan(plan([A, B]), banned, T0)).toEqual([{ kind: "excluded_place", stop: "B" }]);
  });
});

describe("budgetRepair", () => {
  it("offers the lowest-scored stop the walker did not keep and the change did not add", () => {
    expect(budgetRepair([A, B], state())?.id).toBe("b");
    expect(budgetRepair([A, B], state(), ["b"])?.id).toBe("a");
    expect(budgetRepair([A], state(), ["a"])).toBeNull();
  });
});

describe("the violating card", () => {
  const preview: ProposalPreview = { status: "violates", violations: [{ kind: "budget", planMin: 69, limitMin: 30 }], planMin: 69, repair: { id: "b", name: "Old Cathedral" } };
  const card = { adds: [{ name: "Kiosk", coordinates: origin }], dropNames: [], headBack: false };

  it("says what is wrong in code-written words, and has no Approve", () => {
    expect(proposalLines(card, preview, "he")).toEqual({ line1: "+ Kiosk", line2: "המסלול דורש 69 דק׳, יש לך 30. להוריד את Old Cathedral?", actionable: false });
    expect(proposalLines(card, preview, "en").line2).toBe("This needs 69 min, you have 30. Drop Old Cathedral?");
  });

  it("offers the drop and the walk over time as its two ways out", () => {
    expect(violationButtons(preview, "he")).toEqual({ drop: "להוריד את Old Cathedral", over: "לאשר 69 דק׳", retry: null });
    const loop: ProposalPreview = { status: "violates", violations: [{ kind: "loop", endGapM: 900 }], planMin: 40 };
    expect(violationButtons(loop, "en")).toEqual({ drop: null, over: null, retry: null });
    expect(proposalLines(card, loop, "en").line2).toBe("This route doesn't end back at the start.");
  });
});

describe("retracing (round 5, review)", () => {
  const M = 1 / 111_320;
  const at = (northM: number, eastM = 0) => ({ lat: 32.08 + northM * M, lng: 34.78 + (eastM * M) / Math.cos((32.08 * Math.PI) / 180) });
  const looping = () => applyOps(seedPlanState({ orderedAttractions: [A, B] }, { origin: at(0) }, T0), [{ op: "set_loop", on: true }], T0).state;
  const walked = [at(0), at(500)];

  it("a way home along the street already walked is a retrace, though the new line never repeats itself", () => {
    // From 500 m up the street: on north, across, and then home back down the walked street.
    const line = [at(500), at(700), at(700, 100), at(450, 100), at(450, 0), at(0)];
    expect(validatePlan(plan([A, B], { geometry: line }), looping(), T0)).toEqual([]);
    expect(validatePlan(plan([A, B], { geometry: line }), looping(), T0, { walked }).map((v) => v.kind)).toEqual(["retrace"]);
  });

  it("the first and last metres, the start's surroundings and a crossing do not count", () => {
    const line = [at(500), at(700), at(700, 100), at(250, 100), at(250, -100), at(0, -100), at(0, 0)];
    expect(validatePlan(plan([A, B], { geometry: line }), looping(), T0, { walked })).toEqual([]);
  });

  it("250 m of repeated street on a long walk is a retrace too: no share of the length is free", () => {
    const line = [at(0), at(1000), at(1000, 400), at(750, 400), at(1000, 400), at(1000, 800), at(0, 800), at(0)];
    const out = validatePlan(plan([A, B], { geometry: line }), looping(), T0);
    expect(out.map((v) => v.kind)).toEqual(["retrace"]);
  });
});

describe("what counts as going along the walked street (round 5, final review)", () => {
  const M = 1 / 111_320;
  const at = (northM: number, eastM = 0) => ({ lat: 32.08 + northM * M, lng: 34.78 + (eastM * M) / Math.cos((32.08 * Math.PI) / 180) });
  const looping = () => applyOps(seedPlanState({ orderedAttractions: [A, B] }, { origin: at(0) }, T0), [{ op: "set_loop", on: true }], T0).state;
  const judge = (line: Array<{ lat: number; lng: number }>, walked: Array<{ lat: number; lng: number }>) =>
    validatePlan(plan([A, B], { geometry: line }), looping(), T0, { walked }).map((v) => v.kind);

  it("five crossings of the walked street are not a retrace", () => {
    const walked = [at(0), at(1200)];
    // A zigzag cutting the walked street five times at 45 degrees, then home 300 m to the side.
    const line = [at(1200, 0), at(1200, 100), at(1000, -100), at(800, 100), at(600, -100), at(400, 100), at(200, -100), at(0, -100), at(0, 0)];
    expect(judge(line, walked)).toEqual([]);
  });

  it("a parallel street 18 m away passes, even with the walked track 5 m off toward it", () => {
    const walked = [at(0, 0), at(80, 0), at(120, 5), at(600, 5)];
    const line = [at(600, 0), at(600, 18), at(100, 18), at(100, 120), at(0, 120), at(0, 0)];
    expect(judge(line, walked)).toEqual([]);
  });

  it("coming back along the same street is still refused, also with a jittery track", () => {
    const walked = Array.from({ length: 400 }, (_, i) => at(i * 1.4, i % 2 ? 4 : -4));
    const line = [at(560, 0), at(600, 0), at(600, 100), at(450, 100), at(450, 0), at(0, 0)];
    expect(judge(line, walked)).toEqual(["retrace"]);
    expect(judge(line, [at(0), at(560)])).toEqual(["retrace"]);
  });
});
