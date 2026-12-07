import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/route-choice/walker", () => ({ loadWalkerFacts: vi.fn(async () => null), serviceClient: () => null, consented: async () => false }));
vi.mock("@/lib/assistant/tools", () => ({
  runTool: vi.fn(async (_name: string, raw: string, state: { candidates: Array<{ id: string }> }) => {
    const stops = (JSON.parse(raw).stop_ids as string[]).map((id) => state.candidates.find((c) => c.id === id));
    return { output: JSON.stringify({ verdict: { totalMin: 30, walkKm: 0.44, rules: [] } }), state, action: { type: "build", origin: { lat: 0, lng: 0.5 }, params: {}, stops, ordered: true } };
  }),
}));

import { bestOfN, setBestOfNObserver, type BestOfNEvent } from "@/lib/ai-builder/best-of-n";
import { setBestOfNCapStore } from "@/lib/route-choice/daily-cap";
import { resetRouteChoiceState, routeChoiceFlags } from "@/lib/route-choice/flags";
import { makeBudget } from "@/lib/walk/routing-budget";
import { memoryUsageStore } from "../helpers/usage-store";

const place = (id: string, category: string) => ({ id, name: `Place ${id}`, coordinates: { lat: 0.001, lng: 0.5 }, category, placeId: id });
const parks = [place("a", "park"), place("b", "park")];
const museums = [place("c", "museum"), place("d", "museum")];
const action = { type: "build", origin: { lat: 0, lng: 0.5 }, params: {}, stops: parks } as never;
const altCall = async () => ({ inTok: 10, outTok: 10, toolCalls: [{ id: "x", type: "function", function: { name: "propose_alternatives", arguments: JSON.stringify({ walks: [{ stop_ids: ["c", "d"], ordered: true }] }) } }] });

beforeEach(() => {
  resetRouteChoiceState();
  setBestOfNCapStore(memoryUsageStore().store);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  setBestOfNObserver(null);
  setBestOfNCapStore(undefined);
});

const rankerPickWith = async (profile?: Record<string, unknown>) => {
  let seen: BestOfNEvent | null = null;
  setBestOfNObserver((e) => (seen = e));
  await bestOfN({
    flags: routeChoiceFlags({ ROUTE_BEST_OF_N: "1", ROUTE_BEST_OF_N_SHADOW: "1", ROUTE_RANKER: "shadow" }),
    userId: "u1",
    choice: { provider: "anthropic", model: "claude-sonnet-4-6" } as never,
    call: altCall as never,
    budget: makeBudget(0),
    state: { candidates: [...parks, ...museums], params: {} } as never,
    messages: [],
    signal: new AbortController().signal,
    billedMicros: 0,
    ceilingMicros: 400_000,
    action,
    output: JSON.stringify({ verdict: { totalMin: 30, walkKm: 0.44, rules: [] } }),
    request: {},
    pinnedIds: [],
    judge: null,
    fetchWays: async () => [],
    ...(profile ? { profile } : {}),
  });
  return seen!.log.rankerPick;
};

describe("the build's id (ROUTE_TASTE_LEARN)", () => {
  it("bestOfN stores the event row under the id the app was given", async () => {
    vi.stubEnv("ROUTE_CHOICE_LOG_DB", "1");
    const store = await import("@/lib/route-choice/store");
    const spy = vi.spyOn(store, "storeChoice").mockResolvedValue(undefined);
    await bestOfN({
      flags: routeChoiceFlags({ ROUTE_BEST_OF_N: "1", ROUTE_BEST_OF_N_SHADOW: "1" }),
      userId: "u1",
      eventId: "ref-1",
      choice: { provider: "anthropic", model: "claude-sonnet-4-6" } as never,
      call: altCall as never,
      budget: makeBudget(0),
      state: { candidates: [...parks, ...museums], params: {} } as never,
      messages: [],
      signal: new AbortController().signal,
      billedMicros: 0,
      ceilingMicros: 400_000,
      action,
      output: JSON.stringify({ verdict: { totalMin: 30, walkKm: 0.44, rules: [] } }),
      request: {},
      pinnedIds: [],
      judge: null,
      fetchWays: async () => [],
    });
    vi.unstubAllEnvs();
    expect(spy.mock.calls[0][0]).toMatchObject({ id: "ref-1", user_id: "u1" });
    spy.mockRestore();
  });
});

describe("profile starting point reaches the ranker", () => {
  it("global weights pick the museums; a walker who set parks 'more' and nature_parks gets the parks", async () => {
    expect(await rankerPickWith()).toBe("B");
    expect(await rankerPickWith({ tastes: { park: "more", museum: "less" }, attractionFocus: ["nature_parks"] })).toBe("A");
  });
});
