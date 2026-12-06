import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { callAnthropic } = vi.hoisted(() => ({ callAnthropic: vi.fn() }));
vi.mock("@/lib/llm/providers/anthropic", () => ({ callAnthropic }));

import { judgeFor } from "@/lib/ai-builder/best-of-n";
import { estimateCostMicros } from "@/lib/llm/pricing";
import { chooseRoute } from "@/lib/route-choice";
import { judgeDisabledToday, resetRouteChoiceState, routeChoiceFlags } from "@/lib/route-choice/flags";

import { cand } from "./helpers";

beforeEach(() => {
  resetRouteChoiceState();
  callAnthropic.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllEnvs());

const flags = (model?: string, shadow = true) => routeChoiceFlags({ ROUTE_JUDGE_MODEL: model, ROUTE_BEST_OF_N_SHADOW: shadow ? "1" : undefined });
const run = (judge: ReturnType<typeof judgeFor>) =>
  chooseRoute<string>({ a: cand("A", ["a1"]), requiredIds: [], makeB: async () => ({ candidate: cand("B", ["b1", "b2"]) }), judge: judge?.judge ?? null, summaryVersion: judge?.summaryVersion });

describe("judge selection", () => {
  it("unset, none and an unknown id are the hand scorer; unknown warns", () => {
    expect(flags().judge).toBe("none");
    expect(flags("none").judge).toBe("none");
    expect(console.warn).not.toHaveBeenCalled();
    expect(flags("gpt-9").judge).toBe("none");
    expect(console.warn).toHaveBeenCalled();
    expect(flags("jev").judge).toBe("jev");
    expect(flags("claude-haiku-5-5").judge).toBe("claude-haiku-5-5");
  });
  it("haiku without shadow is never called", async () => {
    const r = await run(judgeFor(flags("claude-haiku-5-5", false)));
    expect(callAnthropic).not.toHaveBeenCalled();
    expect(r.log.fallbackUsed).toBe("no_judge");
  });
  it("haiku in shadow is the pinned model, gets v2 summaries with flags, and the hand pick is logged too", async () => {
    callAnthropic.mockResolvedValue({ text: JSON.stringify({ winner: "tie", confidence: 1, violations: { X: [], Y: [] }, reason: "" }), inTok: 1000, outTok: 100 });
    const r = await run(judgeFor(flags("claude-haiku-5-5")));
    expect(callAnthropic).toHaveBeenCalledTimes(2);
    expect(callAnthropic.mock.calls[0][0].model).toBe("claude-haiku-5-5");
    expect(callAnthropic.mock.calls[0][0].user).toContain('"stopCount"');
    expect(callAnthropic.mock.calls[0][0].user).toContain('"flags"');
    expect(r.log.judge).toBe("haiku");
    expect(r.log.handPick).toBeDefined();
    expect(r.log.costMicros.judge).toBe(2 * (1000 + 500));
  });
  it("the two swap calls run in parallel", async () => {
    let open = 0;
    let most = 0;
    callAnthropic.mockImplementation(async () => {
      most = Math.max(most, (open += 1));
      await new Promise((r) => setTimeout(r, 5));
      open -= 1;
      return { text: "{}", inTok: 1, outTok: 1 };
    });
    await run(judgeFor(flags("claude-haiku-5-5")));
    expect(most).toBe(2);
  });
  it("a billing error turns the judge off for the day", async () => {
    callAnthropic.mockRejectedValue(new Error("Anthropic 400: credit balance is too low"));
    await run(judgeFor(flags("claude-haiku-5-5")));
    expect(judgeDisabledToday()).toBe(true);
    expect(judgeFor(flags("claude-haiku-5-5"))).toBeNull();
  });
  it("prices Haiku 5.5 at $1 / $5 until the price page is checked", () => {
    expect(estimateCostMicros("claude-haiku-5-5", 1000, 100)).toBe(1500);
  });
});
