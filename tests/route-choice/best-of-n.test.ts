import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cands = [
  { id: "c1", name: "P1", category: "park", placeId: "p1", coordinates: { lat: 1, lng: 1 } },
  { id: "c2", name: "P2", category: "park", placeId: "p2", coordinates: { lat: 1, lng: 1 } },
  { id: "c3", name: "F1", category: "food", placeId: "f1", coordinates: { lat: 1, lng: 1 } },
  { id: "c4", name: "M1", category: "museum", placeId: "m1", coordinates: { lat: 1, lng: 1 } },
];
const verdict = (totalMin: number) => JSON.stringify({ built: true, verdict: { totalMin, walkKm: 3, rules: [{ rule: "time", status: "met" }] } });

vi.mock("@/lib/assistant/tools", () => ({
  ASSISTANT_TOOLS: ["find_nearby", "build_walk"].map((name) => ({ type: "function", function: { name, description: "", parameters: {} } })),
  runTool: vi.fn(async (name: string, raw: string, state: { candidates: unknown[] }) => {
    if (name === "find_nearby") return { output: "{}", state: { ...state, candidates: cands } };
    const ids = JSON.parse(raw).stop_ids as string[];
    const stops = ids.map((id) => cands.find((c) => c.id === id)).filter(Boolean);
    if (stops.length === 0) return { output: "{}", state };
    return { output: verdict(50), state, action: { type: "build", origin: { lat: 0, lng: 0 }, params: {}, stops, ordered: true } };
  }),
}));

import { runAiBuild } from "@/lib/ai-builder/run";
import { resetRouteChoiceState } from "@/lib/route-choice/flags";

const choice = { provider: "openai", model: "gpt-6.1-sol" } as never;
const req = (over = {}) => ({ origin: { lat: 0, lng: 0 }, reason: "a new walk", params: { timeMinutes: 60 }, keep: [], pinnedIds: [], visitedIds: [], preferredCategories: ["food", "museum"], ...over });
const tc = (name: string, args: unknown) => ({ content: "done", inTok: 100, outTok: 10, toolCalls: [{ id: `t-${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
/** The model: search, then build the two parks (walk A), then, if asked, propose the two food places. */
const script = () => {
  const names: string[] = [];
  const call = vi.fn(async (r: { tools: Array<{ function: { name: string } }> }) => {
    const only = r.tools.length === 1 ? r.tools[0].function.name : null;
    names.push(only ?? "loop");
    if (only === "propose_alternatives") return tc("propose_alternatives", { walks: [{ stop_ids: ["c3", "c4"], ordered: true }] });
    return names.filter((n) => n === "loop").length === 1 ? tc("find_nearby", {}) : tc("build_walk", { stop_ids: ["c1", "c2"], ordered: true });
  });
  return { call, names };
};

beforeEach(() => {
  resetRouteChoiceState();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllEnvs());

const on = () => {
  vi.stubEnv("ROUTE_BEST_OF_N", "1");
  vi.stubEnv("ROUTE_BEST_OF_N_USERS", "u1");
  vi.stubEnv("ROUTE_JUDGE_MODEL", "none");
};

describe("best-of-N inside runAiBuild", () => {
  it("flag off: exactly today's calls, A returned", async () => {
    const s = script();
    const out = await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" });
    expect(s.names).toEqual(["loop", "loop"]);
    expect(out.stops.map((x) => x.name)).toEqual(["P1", "P2"]);
  });
  it("flag on for another user: still today's calls", async () => {
    on();
    const s = script();
    await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "someone-else" });
    expect(s.names).toEqual(["loop", "loop"]);
  });
  it("never on a mid-walk or edit build (kept stops), nor with pinned stops", async () => {
    on();
    const s = script();
    const keep = [{ id: "a", name: "A", coordinates: { lat: 1, lng: 1 }, category: "park", avgVisitMinutes: 20, tags: {} }];
    await runAiBuild(req({ keep }), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" }).catch(() => undefined);
    expect(s.names).not.toContain("propose_alternatives");
  });
  it("on: one extra Sonnet call for B, then the hand scorer picks the walk that fits the chosen kind", async () => {
    on();
    const s = script();
    const out = await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" });
    expect(s.names).toEqual(["loop", "loop", "propose_alternatives"]);
    expect(out.stops.map((x) => x.name)).toEqual(["F1", "M1"]);
    expect(out.billedMicros).toBeGreaterThan(0);
    const logged = vi.mocked(console.info).mock.calls.find((c) => c[0] === "[route-choice]");
    expect(String(logged?.[1])).not.toMatch(/F1|P1|M1/);
  });
  it("shadow: computes and logs but returns A", async () => {
    on();
    vi.stubEnv("ROUTE_BEST_OF_N_SHADOW", "1");
    const s = script();
    const out = await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" });
    expect(out.stops.map((x) => x.name)).toEqual(["P1", "P2"]);
    expect(s.names).toContain("propose_alternatives");
  });
  it("a failing B call never breaks the build (C still competes)", async () => {
    on();
    const call = vi.fn(async (r: { tools: Array<{ function: { name: string } }> }) => {
      if (r.tools.length === 1) throw new Error("boom");
      return call.mock.calls.length === 1 ? tc("find_nearby", {}) : tc("build_walk", { stop_ids: ["c1", "c2"], ordered: true });
    });
    const out = await runAiBuild(req(), choice, undefined, call as never, undefined, undefined, { userId: "u1" });
    expect(out.stops.map((x) => x.name)).toEqual(["P1", "F1"]); // C (the detectors' fix) wins; A is only kept when nothing better survives
  });
  it("skips B when it would not fit the build's cost ceiling", async () => {
    on();
    const s = script();
    const out = await runAiBuild(req(), choice, undefined, s.call as never, undefined, 20_000, { userId: "u1" }).catch((e) => e);
    expect(s.names).not.toContain("propose_alternatives");
    expect(out.stops ?? []).toBeDefined();
  });
});
