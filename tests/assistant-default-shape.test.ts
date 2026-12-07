/** Stability B8: an open walk built in the chat is a loop with as little repeated street as possible, and the default is soft. */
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
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));

import { applyDefaultShape, shapeLine } from "@/lib/assistant/default-shape";
import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { runTool } from "@/lib/assistant/tools";
import { runAssistantTurn } from "@/lib/assistant/turn";
import { analyzeRoute } from "@/lib/walk/route-quality";

const MID = { lat: START.lat, lng: START.lng + 4 * 0.0016 };
const state = (params: AssistantState["params"] = {}, category: "park" | "area" = "park"): AssistantState => ({
  ...EMPTY_STATE,
  origin: START,
  limitsSettled: true,
  params,
  candidates: [
    { id: "c1", name: "גן מאיר", coordinates: GAN_MEIR, category, placeId: "g1" },
    { id: "c2", name: "הפלאפל", coordinates: FALAFEL, category: category === "area" ? "area" : "food", placeId: "g2" },
    { id: "c3", name: "הכיכר", coordinates: MID, category, placeId: "g3" },
  ],
});
const build = (s: AssistantState, ids = ["c1", "c2"]) => runTool("build_walk", JSON.stringify({ stop_ids: ids }), s);

beforeEach(() => {
  router = ladder();
});

describe("B8: the default loop", () => {
  it("an open request with two places is a loop that repeats no street", async () => {
    const r = await build(state());
    expect(r.action?.params.endDistanceKm).toBe(0);
    expect(r.action?.params.appLoop).toBe(true);
    expect(analyzeRoute(r.action!.geometry!, []).repeatedKm).toBeLessThanOrEqual(0.05);
    expect(r.state.appShape?.repeatKm).toBeUndefined();
  });

  it("find_clean_walk searches for a loop by default", async () => {
    const r = await runTool("find_clean_walk", '{"count":3}', state());
    expect(JSON.parse(r.output).stop_ids).toHaveLength(3);
    expect(r.state.params.endDistanceKm).toBe(0);
    expect(r.state.params.appLoop).toBe(true);
  });

  it("one named destination stays A to B", async () => {
    const r = await build(state(), ["c2"]);
    expect(r.action).toBeDefined();
    expect(r.action?.params.endDistanceKm).toBeUndefined();
    expect(r.action?.params.appLoop).toBeUndefined();
  });

  it.each([
    ["end_at", { order: { endAt: "c2" } }],
    ["transit back", { transit: { back: true } }],
    ["a stated or saved end distance", { endDistanceKm: 2 }],
    ["not a loop", { noLoop: true }],
    ["a stated no-repeat", { noRepeat: false }],
  ])("%s: no default loop", (_name, params) => {
    const s = state(params as AssistantState["params"]);
    applyDefaultShape(s, s.candidates.slice(0, 2));
    expect(s.params.appLoop).toBeUndefined();
    expect(s.params.endDistanceKm).toBe((params as { endDistanceKm?: number }).endDistanceKm);
  });

  it("a walk in progress, a saved walk, and an edit of the walk on the map are not given a loop", () => {
    const stops = state().candidates.slice(0, 2);
    for (const current of [{ ids: ["c1", "c2"], source: "walking" as const }, { ids: ["x"], source: "saved" as const }, { ids: ["c1"], source: "plan" as const }]) {
      const s = { ...state(), current };
      applyDefaultShape(s, stops);
      expect(s.params.appLoop, current.source).toBeUndefined();
    }
    const mid = { ...state(), loopHome: START };
    applyDefaultShape(mid, stops);
    expect(mid.params.appLoop).toBeUndefined();
    // A new walk asked for while an old plan is on the map is not an edit of it.
    const fresh = { ...state(), current: { ids: ["old"], source: "plan" as const } };
    applyDefaultShape(fresh, stops);
    expect(fresh.params.appLoop).toBe(true);
  });

  it("a default already set is taken off when the stops become one place or a destination", () => {
    const s = state({ endDistanceKm: 0, noRepeat: true, appLoop: true });
    s.noRepeatFromLoop = true;
    applyDefaultShape(s, [s.candidates[1]]);
    expect(s.params).toEqual({});
  });

  it("survives a follow-up: stored with the chat and kept on an edit of the walk it built", async () => {
    const first = await build(state());
    const stored = asState(JSON.parse(JSON.stringify(first.state)));
    expect(stored.params.appLoop).toBe(true);
    const again = await runTool("estimate_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), { ...stored, current: { ids: ["c1", "c2"], source: "plan" } });
    expect(again.state.params.endDistanceKm).toBe(0);
    expect(again.state.params.appLoop).toBe(true);
  });

  it("no clean loop exists: it is still built with the least repeat, and one short line says how much", async () => {
    router = ladder({ deadEnd: true });
    const r = await build(state());
    expect(r.action).toBeDefined();
    const km = r.state.appShape?.repeatKm ?? 0;
    expect(km).toBeGreaterThan(0.3);
    expect(shapeLine({ repeatKm: km }, false)).toMatch(/no fully clean loop: about [\d.]+ km/);
    expect(JSON.parse(r.output).verdict.broken).toBe(false);
  });

  it("the turn's reply carries that line, and no question or chips about the rule", async () => {
    router = ladder({ deadEnd: true });
    const call = vi.fn()
      .mockResolvedValueOnce({ content: null, toolCalls: [{ id: "t1", type: "function", function: { name: "build_walk", arguments: '{"stop_ids":["c1","c2"]}' } }], inTok: 1, outTok: 1 })
      .mockResolvedValueOnce({ content: "Built your walk.", toolCalls: [], inTok: 1, outTok: 1 });
    const r = await runAssistantTurn({ summary: null, history: [{ role: "user", content: "a walk with two places" }], state: state(), choice: { provider: "openai", model: "gpt-6.1-sol" } }, { call: call as never });
    expect(r.action).toBeDefined();
    expect(r.reply).toContain("no fully clean loop");
    expect(r.choices).toBeUndefined();
    expect(r.state.offer).toBeUndefined();
  });

  it("a loop the walker asked for is as strict as before: the same dead end is refused", async () => {
    router = ladder({ deadEnd: true });
    const r = await build(state({ endDistanceKm: 0, noRepeat: true }));
    expect(r.action).toBeUndefined();
    expect(JSON.parse(r.output).error).toBeDefined();
  });

  it("a loop that breaks the time limit is not the reason for a refusal: the walk is built without it, with one line", async () => {
    const r = await build(state({ timeMinutes: 20 }, "area"));
    expect(r.action).toBeDefined();
    expect(r.action?.params.endDistanceKm).toBeUndefined();
    expect(r.action?.params.appLoop).toBeUndefined();
    expect(r.state.appShape).toEqual({ open: true });
    expect(shapeLine(r.state.appShape, false)).toContain("did not fit your rules");
  });

  it("the same limit on a loop the walker asked for is still refused", async () => {
    const r = await build(state({ timeMinutes: 20, endDistanceKm: 0, noRepeat: true }, "area"));
    expect(r.action).toBeUndefined();
  });

  it("with the router down the default loop is built with no 'could not verify' about it", async () => {
    router = (() => { throw new Error("down"); }) as never;
    const r = await build(state());
    const out = JSON.parse(r.output);
    expect((out.not_checked ?? []).map((x: { rule: string }) => x.rule)).not.toContain("loop");
    expect((out.not_checked ?? []).map((x: { rule: string }) => x.rule)).not.toContain("no_repeat");
  });
});
