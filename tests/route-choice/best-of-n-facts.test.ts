import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { loadWalkerFacts } = vi.hoisted(() => ({ loadWalkerFacts: vi.fn() }));
vi.mock("@/lib/route-choice/walker", () => ({ loadWalkerFacts }));

import { bestOfN, setBestOfNObserver, type BestOfNEvent } from "@/lib/ai-builder/best-of-n";
import type { BuildAction } from "@/lib/assistant/state";
import { resetRouteChoiceState, routeChoiceFlags } from "@/lib/route-choice/flags";
import { setBestOfNCapStore } from "@/lib/route-choice/daily-cap";
import { memoryUsageStore } from "../helpers/usage-store";
import { parseBackWays } from "@/lib/walk/back-ways";
import { makeBudget } from "@/lib/walk/routing-budget";

const at = (lat: number, lng = 0.5) => ({ lat, lng });
const place = (id: string, lat: number) => ({ id, name: `Place ${id}`, coordinates: at(lat), category: "park", placeId: id }) as never;
const geometry = Array.from({ length: 41 }, (_, i) => at(i * 0.0001)); // 444 m north
const action = { type: "build", origin: at(0), params: { paceMinPerKm: 12 }, stops: [place("a", 0.002), place("b", 0.004)], geometry } as unknown as BuildAction;
const output = JSON.stringify({ verdict: { totalMin: 30, walkKm: 0.44, rules: [] } });

beforeEach(() => setBestOfNCapStore(memoryUsageStore().store));
afterEach(() => {
  setBestOfNObserver(null);
  setBestOfNCapStore(undefined);
});

describe("bestOfN fills the measured facts", () => {
  it("votes, detours, back-ways and private metres reach the features", async () => {
    resetRouteChoiceState();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    loadWalkerFacts.mockResolvedValue({ vote: (p: { name: string }) => (p.name === "Place b" ? -1 : undefined) });
    let seen: BestOfNEvent | null = null;
    setBestOfNObserver((e) => (seen = e));
    await bestOfN({
      flags: routeChoiceFlags({ ROUTE_BEST_OF_N: "1", ROUTE_BEST_OF_N_SHADOW: "1" }),
      userId: "u1",
      choice: { provider: "anthropic", model: "claude-sonnet-4-6" } as never,
      call: (async () => ({ toolCalls: [], inTok: 0, outTok: 0 })) as never,
      budget: makeBudget(0),
      state: { candidates: [], params: {} } as never,
      messages: [],
      signal: new AbortController().signal,
      billedMicros: 0,
      ceilingMicros: 1_000_000,
      action,
      output,
      request: {},
      pinnedIds: [],
      judge: null,
      fetchWays: async () => parseBackWays([{ type: "way", tags: { highway: "footway", access: "no" }, geometry: [{ lat: 0.0022, lon: 0.5 }, { lat: 0.0036, lon: 0.5 }] }]),
    });
    const a = seen!.candidates[0].features;
    expect(a.stops.map((s) => s.vote)).toEqual([undefined, -1]);
    expect(a.stops[0].detourMin).toBeDefined();
    expect(a.backWayM).toBeGreaterThan(100);
    expect(a.privateM).toBeGreaterThan(100);
    expect(a.stops[1].legBackWayM).toBeGreaterThan(100);
    expect(loadWalkerFacts).toHaveBeenCalledWith("u1");
    expect(Object.keys(seen!.log.generated)).not.toContain("Dcomfort");
  });

  it("the D generators are tried only with ROUTE_GENERATORS, and the router only within the turn's budget", async () => {
    resetRouteChoiceState();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    loadWalkerFacts.mockResolvedValue(null);
    let seen: BestOfNEvent | null = null;
    setBestOfNObserver((e) => (seen = e));
    const directions = vi.fn();
    await bestOfN({
      flags: routeChoiceFlags({ ROUTE_BEST_OF_N: "1", ROUTE_BEST_OF_N_SHADOW: "1", ROUTE_GENERATORS: "1" }),
      choice: { provider: "anthropic", model: "claude-sonnet-4-6" } as never,
      call: (async () => ({ toolCalls: [], inTok: 0, outTok: 0 })) as never,
      budget: makeBudget(0),
      state: { candidates: [], params: {} } as never,
      messages: [],
      signal: new AbortController().signal,
      billedMicros: 0,
      ceilingMicros: 1_000_000,
      action,
      output,
      request: { askedMin: 30 },
      pinnedIds: [],
      judge: null,
      fetchWays: async () => [],
      directions,
    });
    expect(Object.keys(seen!.log.generated)).toEqual(expect.arrayContaining(["D+", "D-", "Dmix", "Dcomfort"]));
    expect(seen!.log.generated["D+"]).toBe("none");
    expect(directions).not.toHaveBeenCalled();
  });
});
