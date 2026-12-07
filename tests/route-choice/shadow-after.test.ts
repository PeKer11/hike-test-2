import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { fake, scheduled, metered, getUser } = vi.hoisted(() => ({
  fake: { call: (async () => undefined) as unknown as (r: { tools: unknown[] }) => Promise<unknown> },
  scheduled: [] as Array<() => unknown>,
  metered: vi.fn(),
  getUser: vi.fn(async () => ({ data: { user: { id: "u1" } } })),
}));
const cands = [
  { id: "c1", name: "P1", category: "park", placeId: "p1", coordinates: { lat: 1, lng: 1 } },
  { id: "c2", name: "P2", category: "park", placeId: "p2", coordinates: { lat: 1, lng: 1 } },
  { id: "c3", name: "F1", category: "food", placeId: "f1", coordinates: { lat: 1, lng: 1 } },
];
vi.mock("@/lib/assistant/tools", () => ({
  ASSISTANT_TOOLS: ["find_nearby", "build_walk"].map((name) => ({ type: "function", function: { name, description: "", parameters: {} } })),
  runTool: vi.fn(async (name: string, raw: string, state: { candidates: unknown[]; params: object }) => {
    if (name === "find_nearby") return { output: "{}", state: { ...state, candidates: cands } };
    const stops = (JSON.parse(raw).stop_ids as string[]).map((id) => cands.find((c) => c.id === id));
    return { output: JSON.stringify({ built: true, verdict: { totalMin: 50, walkKm: 3, rules: [] } }), state, action: { type: "build", origin: { lat: 0, lng: 0 }, params: state.params, stops, ordered: true } };
  }),
}));
vi.mock("@/lib/llm/providers/anthropic-tools", () => ({ toolCallFor: () => (r: { tools: unknown[] }) => fake.call(r) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (fn: () => unknown) => void scheduled.push(fn) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock("@/lib/api/places-quota", () => ({ createPlacesGate: () => ({ take: async () => true }), placesDailyCap: () => 80 }));
vi.mock("@/lib/llm/llm-client", async (original) => ({
  ...(await original<typeof import("@/lib/llm/llm-client")>()),
  runMeteredTurn: async (_c: unknown, _t: unknown, fn: (c: unknown) => Promise<{ value: unknown }>) => (await fn({ provider: "anthropic", model: "claude-sonnet-5-5" })).value,
  runMeteredBackground: metered,
}));

import { runAiBuild } from "@/lib/ai-builder/run";
import { POST } from "@/app/api/ai-walk-plan/route";
import { aiBuildUserRateLimiter } from "@/lib/api/rate-limit";
import { addDailySpend, resetRouteChoiceState } from "@/lib/route-choice/flags";
import { setBestOfNCapStore } from "@/lib/route-choice/daily-cap";
import { memoryUsageStore } from "../helpers/usage-store";

const tc = (name: string, args: unknown) => ({ content: "done", inTok: 100, outTok: 10, toolCalls: [{ id: `t-${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
let bCalls = 0;
let releaseB: () => void = () => undefined;
const script = () => {
  let n = 0;
  return async (r: { tools: unknown[] }) => {
    if (r.tools.length === 1) {
      bCalls += 1;
      await new Promise<void>((done) => (releaseB = done));
      return tc("propose_alternatives", { walks: [{ stop_ids: ["c3"] }] });
    }
    n += 1;
    return n === 1 ? tc("find_nearby", {}) : tc("build_walk", { stop_ids: ["c1", "c2"] });
  };
};
const req = { origin: { lat: 32, lng: 34 }, reason: "a new walk", params: { timeMinutes: 60 }, keep: [], pinnedIds: [], visitedIds: [] };
const build = () => runAiBuild(req, { provider: "anthropic", model: "claude-sonnet-5-5" } as never, undefined, script() as never, undefined, undefined, { userId: "u1" });
const shadow = (extra: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries({ ROUTE_BEST_OF_N: "1", ROUTE_BEST_OF_N_SHADOW: "1", ROUTE_BEST_OF_N_USERS: "u1", ...extra })) vi.stubEnv(k, v);
};

beforeEach(() => {
  resetRouteChoiceState();
  setBestOfNCapStore(memoryUsageStore().store);
  aiBuildUserRateLimiter.reset();
  bCalls = 0;
  scheduled.length = 0;
  metered.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  setBestOfNCapStore(undefined);
});

describe("shadow runs after the response", () => {
  it("returns A, identical to flag-off, without calling B; the job then spends and reports it", async () => {
    const off = await build();
    expect(off.shadowJob).toBeUndefined();
    shadow();
    const on = await build();
    expect(JSON.stringify(on)).toBe(JSON.stringify(off));
    expect(bCalls).toBe(0);
    const job = on.shadowJob!();
    await vi.waitFor(() => expect(bCalls).toBe(1));
    releaseB();
    expect(await job).toBeGreaterThan(0);
  });
  it("a B that outlives the deadline is still counted", async () => {
    shadow({ ROUTE_BEST_OF_N_DEADLINE_MS: "10" });
    const job = (await build()).shadowJob!();
    await new Promise((r) => setTimeout(r, 40));
    releaseB();
    expect(await job).toBeGreaterThan(0);
  });
  it("no job once the day's best-of-N money is spent", async () => {
    shadow();
    addDailySpend(2_000_000);
    expect((await build()).shadowJob).toBeUndefined();
  });
  it("the route sends the same body as flag-off and meters the job in after()", async () => {
    const post = () => POST(new Request("http://x/api/ai-walk-plan", { method: "POST", body: JSON.stringify({ origin: { lat: 32, lng: 34 } }) }));
    fake.call = script();
    const off = await (await post()).text();
    expect(scheduled).toHaveLength(0);
    shadow();
    fake.call = script();
    expect(await (await post()).text()).toBe(off);
    expect(scheduled).toHaveLength(1);
    expect(metered).not.toHaveBeenCalled();
    await scheduled[0]();
    const [ctx, hold, job] = metered.mock.calls[0];
    expect(ctx).toMatchObject({ userId: "u1" });
    expect(hold).toBeGreaterThan(0);
    expect(hold).toBeLessThan(400_000);
    expect(job).toBeTypeOf("function");
  });
});

describe("runMeteredBackground", () => {
  const real = async () => (await vi.importActual<typeof import("@/lib/llm/llm-client")>("@/lib/llm/llm-client")).runMeteredBackground;
  const budget = () => ({ reserve: vi.fn(async () => undefined), settle: vi.fn(async () => undefined) });
  const ctx = { userId: "u1", ip: "1.1.1.1" };
  it("reserves the hold, runs the job, settles what it spent", async () => {
    const b = budget();
    await (await real())(ctx, 300_000, async () => 1234, { budget: b });
    expect(b.reserve).toHaveBeenCalledWith(ctx, 300_000);
    expect(b.settle).toHaveBeenCalledWith(ctx, 1234, 300_000);
  });
  it("a refused budget means the job never runs", async () => {
    const b = budget();
    b.reserve.mockRejectedValue(new Error("global budget"));
    const job = vi.fn(async () => 1);
    await (await real())(ctx, 1, job, { budget: b });
    expect(job).not.toHaveBeenCalled();
    expect(b.settle).not.toHaveBeenCalled();
  });
  it("a job that throws is swallowed and its whole hold stays counted", async () => {
    const b = budget();
    await expect((await real())(ctx, 500, async () => { throw new Error("boom"); }, { budget: b })).resolves.toBeUndefined();
    expect(b.settle).toHaveBeenCalledWith(ctx, 500, 500);
  });
});
