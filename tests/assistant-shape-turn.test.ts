import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordinates } from "@/lib/types";
import { FALAFEL, GAN_MEIR, ladder, START } from "./helpers/ladder";

vi.mock("server-only", () => ({}));
let router = ladder();
vi.mock("@/lib/walk/ors-route", () => ({
  orsRoute: (w: Coordinates[], avoid: never) => router(w, avoid),
  isRouteCached: () => false,
  routeDetail: () => undefined,
  joinRouteDetail: () => {},
}));
vi.mock("@/lib/api/ors-client", () => ({
  getMatrix: vi.fn(async () => {
    throw new Error("no network in tests");
  }),
}));

import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { runShapeTurn } from "@/lib/assistant/shape-turn";
import { analyzeRoute } from "@/lib/walk/route-quality";
import { haversineDistance } from "@/lib/utils/geo";

const state = (params: AssistantState["params"] = {}): AssistantState => ({
  ...EMPTY_STATE,
  origin: START,
  limitsSettled: true,
  params,
  chosen: ["c1", "c2"],
  candidates: [
    { id: "c1", name: "גן מאיר", coordinates: GAN_MEIR, category: "park", placeId: "g1" },
    { id: "c2", name: "הפלאפל", coordinates: FALAFEL, category: "food", placeId: "g2" },
  ],
});

beforeEach(() => {
  router = ladder();
});

describe("shape turn: 'make it circular' without the model", () => {
  it("builds a loop that repeats no street, quotes real minutes, and never calls the model", async () => {
    const call = vi.fn();
    const r = await runShapeTurn({ state: state(), message: "עכשיו אני רוצה שיהיה מעגלי" }, { call });
    expect(call).not.toHaveBeenCalled();
    expect(r).not.toBeNull();
    expect(r!.action?.geometry).toBeDefined();
    expect(r!.action?.params.endDistanceKm).toBe(0);
    expect(analyzeRoute(r!.action!.geometry!, []).repeatedKm).toBeLessThanOrEqual(0.05);
    expect(r!.reply).toContain("מעגלי");
    expect(r!.reply).toMatch(/\d+ דק׳/);
    expect(r!.billedMicros).toBe(0);
  });

  it("a mixed message is not a shape turn", async () => {
    const r = await runShapeTurn({ state: state(), message: "מעגלי עם בית קפה" });
    expect(r).toBeNull();
  });

  it("on a dead end it says so honestly and offers to accept the repeat", async () => {
    router = ladder({ deadEnd: true });
    const r = await runShapeTurn({ state: state(), message: "עכשיו אני רוצה שיהיה מעגלי" });
    expect(r!.action).toBeUndefined();
    expect(r!.reply).toContain("לא מצאתי דרך מעגלית");
    expect(r!.reply).not.toContain("בניתי");
    expect(r!.choices?.some((c) => c.startsWith("לאשר עם"))).toBe(true);
  });

  it("tapping 'accept with the repeat' builds the loop with the repeat", async () => {
    router = ladder({ deadEnd: true });
    const first = await runShapeTurn({ state: state(), message: "עכשיו אני רוצה שיהיה מעגלי" });
    const accept = first!.choices!.find((c) => c.startsWith("לאשר עם"))!;
    const r = await runShapeTurn({ state: first!.state, message: accept });
    expect(r!.action?.geometry).toBeDefined();
    expect(r!.action?.params.endDistanceKm).toBe(0);
    expect(r!.action?.params.noRepeat).toBeFalsy();
  });

  it("a loop longer than the time asked for is refused with the real minutes and a 'without' choice", async () => {
    const r = await runShapeTurn({ state: state({ timeMinutes: 60 }), message: "עכשיו אני רוצה שיהיה מעגלי" });
    expect(r!.action).toBeUndefined();
    expect(r!.reply).toContain("(ביקשת 60)");
    expect(r!.reply).not.toContain("בניתי");
    expect(r!.choices?.some((c) => c.startsWith("בלי"))).toBe(true);
  });
});

describe("'no street twice' alone (review M2)", () => {
  it("does not turn a one-way walk into a loop", async () => {
    expect(await runShapeTurn({ state: state(), message: "בלי לחזור על אותו רחוב פעמיים" })).toBeNull();
  });
  it("on a walk that is already a loop it re-routes the loop without repeats", async () => {
    const r = await runShapeTurn({ state: state({ endDistanceKm: 0, noRepeat: false }), message: "בלי לחזור על אותו רחוב פעמיים" });
    expect(r!.action?.params).toMatchObject({ endDistanceKm: 0, noRepeat: true });
  });
});

describe("mid-walk, a loop closes at the walk's start, not where the walker stands (review M3)", () => {
  const walkingState = (): AssistantState => ({ ...state(), origin: GAN_MEIR, loopHome: START, chosen: ["c2"] });

  it("the built line ends within 50 m of the walk start", async () => {
    const r = await runShapeTurn({ state: walkingState(), message: "עכשיו אני רוצה שיהיה מעגלי", walking: true });
    const line = r!.action!.geometry!;
    expect(haversineDistance(line[line.length - 1], START)).toBeLessThanOrEqual(50);
    expect(haversineDistance(line[0], GAN_MEIR)).toBeLessThanOrEqual(50);
  });

  it("mid-walk with no known walk start, the server builds nothing itself", async () => {
    expect(await runShapeTurn({ state: { ...walkingState(), loopHome: undefined }, message: "עכשיו אני רוצה שיהיה מעגלי", walking: true })).toBeNull();
  });
});

describe("while walking the server never turns 'head back' into a loop (re-review MUST 2)", () => {
  it.each(["בא לי לחזור לנקודת ההתחלה", "אפשר לחזור לנקודת ההתחלה?", "take me back to where I started", "finish where I started now"])("%s", async (message) => {
    expect(await runShapeTurn({ state: { ...state(), loopHome: START }, message, walking: true })).toBeNull();
  });
});
