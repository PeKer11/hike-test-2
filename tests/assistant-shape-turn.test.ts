import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordinates } from "@/lib/types";
import { FALAFEL, GAN_MEIR, ladder, START } from "./helpers/ladder";

vi.mock("server-only", () => ({}));
let router = ladder();
vi.mock("@/lib/walk/ors-route", () => ({
  orsRoute: (w: Coordinates[], avoid: never) => router(w, avoid),
  isRouteCached: () => false,
  routeDetail: () => undefined,
}));
vi.mock("@/lib/api/ors-client", () => ({
  getMatrix: vi.fn(async () => {
    throw new Error("no network in tests");
  }),
}));

import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { runShapeTurn } from "@/lib/assistant/shape-turn";
import { analyzeRoute } from "@/lib/walk/route-quality";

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
