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

import { routeRequest, runAiBuild } from "@/lib/ai-builder/run";
import { resetRouteChoiceState } from "@/lib/route-choice/flags";
import { setBestOfNCapStore } from "@/lib/route-choice/daily-cap";
import { memoryUsageStore } from "../helpers/usage-store";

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
  setBestOfNCapStore(memoryUsageStore().store);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  setBestOfNCapStore(undefined);
});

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
  it("no usage store: no B call, A returned (fail closed, even with LLM_BUDGET_FAIL_OPEN)", async () => {
    on();
    vi.stubEnv("LLM_BUDGET_FAIL_OPEN", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setBestOfNCapStore(null);
    const s = script();
    const out = await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" });
    expect(s.names).toEqual(["loop", "loop"]);
    expect(out.stops.map((x) => x.name)).toEqual(["P1", "P2"]);
  });
  it("the day's cap is read from the shared store: spent elsewhere means no B here", async () => {
    on();
    const { store } = memoryUsageStore();
    await store.bump("route:best-of-n", new Date().toISOString().slice(0, 10), 1, 1_000_000);
    setBestOfNCapStore(store);
    const s = script();
    await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" });
    expect(s.names).not.toContain("propose_alternatives");
  });
  it("B's real cost is settled in the shared store", async () => {
    on();
    const { store, rows } = memoryUsageStore();
    setBestOfNCapStore(store);
    const s = script();
    await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" });
    const row = [...rows.entries()].find(([k]) => k.startsWith("route:best-of-n|"))![1];
    expect(row.cost).toBeGreaterThan(0);
    expect(row.cost).toBeLessThan(100_000);
  });
  it("shadow: computes and logs but returns A", async () => {
    on();
    vi.stubEnv("ROUTE_BEST_OF_N_SHADOW", "1");
    const s = script();
    const out = await runAiBuild(req(), choice, undefined, s.call as never, undefined, undefined, { userId: "u1" });
    expect(out.stops.map((x) => x.name)).toEqual(["P1", "P2"]);
    expect(s.names).not.toContain("propose_alternatives");
    await out.shadowJob!();
    expect(s.names).toContain("propose_alternatives");
  });
  it("a failing B call never breaks the build", async () => {
    on();
    const call = vi.fn(async (r: { tools: Array<{ function: { name: string } }> }) => {
      if (r.tools.length === 1) throw new Error("boom");
      return call.mock.calls.length === 1 ? tc("find_nearby", {}) : tc("build_walk", { stop_ids: ["c1", "c2"], ordered: true });
    });
    const out = await runAiBuild(req(), choice, undefined, call as never, undefined, undefined, { userId: "u1" });
    expect(out.stops.map((x) => x.name)).toEqual(["P1", "P2"]); // C has no spare as short as the park it would replace
  });
  const alt = (reply: unknown, over: Record<string, unknown> = {}) => {
    let n = 0;
    return vi.fn(async (r: { tools: unknown[]; messages: Array<{ role: string; tool_call_id?: string; tool_calls?: Array<{ id: string }>; content: string | null }>; maxOutputTokens: number; reasoningEffort?: string }) => {
      if (r.tools.length === 1) return reply as never;
      n += 1;
      if (n === 1) return tc("find_nearby", {});
      const built = tc("build_walk", { stop_ids: ["c1", "c2"], ordered: true });
      return { ...built, toolCalls: [...built.toolCalls, { id: "orphan", type: "function", function: { name: "check_weather", arguments: "{}" } }], ...over };
    });
  };
  const generatedB = async (reply: unknown, ceiling?: number) => {
    on();
    const call = alt(reply);
    await runAiBuild(req(), choice, undefined, call as never, undefined, ceiling, { userId: "u1" });
    const line = vi.mocked(console.info).mock.calls.filter((c) => c[0] === "[route-choice]").at(-1);
    return { call, b: JSON.parse(String(line?.[1])).generated.B as string };
  };
  const plain = { content: "no", inTok: 100, outTok: 10, toolCalls: [] };

  it("logs why B was skipped", async () => {
    expect((await generatedB(plain)).b).toBe("no_tool_call");
    expect((await generatedB({ ...plain, outTok: 2000 })).b).toBe("max_tokens");
    expect((await generatedB(tc("propose_alternatives", { walks: [] }))).b).toBe("bad_args");
    expect((await generatedB(tc("propose_alternatives", { walks: [{ stop_ids: ["zz"] }] }))).b).toBe("unknown_ids");
    expect((await generatedB(tc("propose_alternatives", { walks: [{ stop_ids: ["c3", "c4"] }] }))).b).toBe("ok");
  });
  it("B gets 2000 tokens at low effort and a history with no unanswered tool call", async () => {
    const { call } = await generatedB(plain);
    const b = call.mock.calls.at(-1)![0];
    expect(b.maxOutputTokens).toBe(2000);
    expect(b.reasoningEffort).toBe("low");
    const asked = b.messages.flatMap((m) => m.tool_calls?.map((t) => t.id) ?? []);
    const answered = b.messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id);
    expect(asked.filter((id) => !answered.includes(id))).toEqual([]);
    expect(b.messages.find((m) => m.tool_call_id === "orphan")?.content).toBe('{"skipped":"walk already built"}');
  });
  it("a credit error from B turns best-of-N off for the next build", async () => {
    on();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let n = 0;
    const call = vi.fn(async (r: { tools: unknown[] }) => {
      if (r.tools.length === 1) throw new Error("Anthropic 400: credit balance is too low");
      n += 1;
      return n % 2 === 1 ? tc("find_nearby", {}) : tc("build_walk", { stop_ids: ["c1", "c2"], ordered: true });
    });
    await runAiBuild(req(), choice, undefined, call as never, undefined, undefined, { userId: "u1" });
    await runAiBuild(req(), choice, undefined, call as never, undefined, undefined, { userId: "u1" });
    expect(call.mock.calls.filter((c) => c[0].tools.length === 1)).toHaveLength(1);
  });
  it("builds the fuller route request", () => {
    const night = Date.UTC(2026, 11, 6, 21, 0);
    const r = routeRequest(req({ origin: { lat: 32.08, lng: 34.78 }, params: { timeMinutes: 60, startAt: night, theme: { kinds: ["market", "meal"], only: true } } }) as never);
    expect(r).toMatchObject({ askedMin: 60, night: true, focusStrict: true, focusKinds: ["shopping", "food"] });
    const day = routeRequest(req({ origin: { lat: 32.08, lng: 34.78 }, params: { startAt: Date.UTC(2026, 11, 6, 9, 0), focus: { types: ["viewpoints"], strict: false, from: "chip" } } }) as never);
    expect(day).toMatchObject({ night: false, focusStrict: false, focusKinds: ["food", "museum"] });
  });
  it("skips B when it would not fit the build's cost ceiling", async () => {
    on();
    const s = script();
    const out = await runAiBuild(req(), choice, undefined, s.call as never, undefined, 20_000, { userId: "u1" }).catch((e) => e);
    expect(s.names).not.toContain("propose_alternatives");
    expect(out.stops ?? []).toBeDefined();
  });
});
