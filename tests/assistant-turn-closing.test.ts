/** Stability B7: the exit with no tool call and the closing note share one short-text check, one cut-off retry, and the closing call has its own clock. */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));
vi.mock("@/lib/api/google-places-client", () => ({ searchTextPlaces: vi.fn(), searchNearbyPlaces: vi.fn() }));

import { EMPTY_STATE } from "@/lib/assistant/state";
import { runAssistantTurn } from "@/lib/assistant/turn";

afterEach(() => vi.restoreAllMocks());

const choice = { provider: "anthropic", model: "claude-sonnet-5-5" } as never;
const state = { ...EMPTY_STATE, limitsSettled: true, origin: { lat: 1, lng: 1 }, candidates: [{ id: "c1", name: "A", coordinates: { lat: 1, lng: 1 }, category: "food" as const, placeId: "p" }] };
const text = (content: string, stopReason?: string) => ({ content, toolCalls: [], inTok: 1, outTok: 1, ...(stopReason ? { stopReason } : {}) });
const buildCall = (content: string | null = null) => ({ content, toolCalls: [{ id: "t1", type: "function" as const, function: { name: "build_walk", arguments: '{"stop_ids":["c1"]}' } }], inTok: 1, outTok: 1 });
const run = (call: never) => runAssistantTurn({ summary: null, history: [{ role: "user", content: "hello there" }], state: { ...EMPTY_STATE }, choice }, { call });
const runBuild = (call: never) => runAssistantTurn({ summary: null, history: [{ role: "user", content: "build it" }], state, choice }, { call });

describe("the exit with no tool call", () => {
  it("a one-letter text gives way to the text written with the earlier tool calls", async () => {
    const call = vi.fn()
      .mockResolvedValueOnce({ content: "Let me check that route for you.", toolCalls: [{ id: "t0", type: "function", function: { name: "estimate_walk", arguments: '{"stop_ids":["c1"]}' } }], inTok: 1, outTok: 1 })
      .mockResolvedValueOnce(text("ס"));
    const r = await runBuild(call as never);
    expect(r.reply).toContain("Let me check that route for you.");
  });
  it("a cut-off text is asked for once more, once, and the shorter answer is shown", async () => {
    const call = vi.fn().mockResolvedValueOnce(text("The walk could be a loop through the old", "max_tokens")).mockResolvedValueOnce(text("Here is a short answer."));
    const r = await run(call as never);
    expect(call).toHaveBeenCalledTimes(2);
    expect(r.reply).toBe("Here is a short answer.");
  });
  it("never more than one retry: a second cut-off is kept as it is, with no third call", async () => {
    const call = vi.fn().mockResolvedValueOnce(text("first part cut", "max_tokens")).mockResolvedValueOnce(text("second part cut", "max_tokens"));
    const r = await run(call as never);
    expect(call).toHaveBeenCalledTimes(2);
    expect(r.reply).toBe("first part cut");
  });
  it("a whole answer costs no extra call", async () => {
    const call = vi.fn().mockResolvedValueOnce(text("All good, here is the answer.", "end_turn"));
    await run(call as never);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe("the closing note after a build", () => {
  it("has its own short limit, not the turn's 75 s", async () => {
    const timeouts: number[] = [];
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => { timeouts.push(ms); return real(ms); });
    const call = vi.fn().mockResolvedValueOnce(buildCall()).mockResolvedValueOnce(text("Building it for you now!"));
    await runBuild(call as never);
    expect(timeouts).toEqual([75_000, 20_000]);
    const turnSignal = call.mock.calls[0][0].signal as AbortSignal;
    expect(call.mock.calls[1][0].signal).not.toBe(turnSignal);
  });
  it("a cut-off closing note is retried once and the retry is shown; never a third call", async () => {
    const call = vi.fn().mockResolvedValueOnce(buildCall()).mockResolvedValueOnce(text("I built the walk and it goes by the", "max_tokens")).mockResolvedValueOnce(text("Built it, enjoy the walk."));
    const r = await runBuild(call as never);
    expect(call).toHaveBeenCalledTimes(3);
    expect(r.reply).toContain("Built it, enjoy the walk.");
  });
});
