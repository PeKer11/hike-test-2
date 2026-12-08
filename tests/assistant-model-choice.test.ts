/** Planning chat: the walker's model and thinking-depth choice. Defaults must be exactly today's request. */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ADVANCED_MODEL, effortForTurn, modelFor, parseChatChoice, turnSetup } from "@/lib/assistant/model-choice";
import { EMPTY_STATE } from "@/lib/assistant/state";
import { runAssistantTurn } from "@/lib/assistant/turn";
import { resolveReasoningEffort } from "@/lib/llm/config";
import { estimateCostMicros } from "@/lib/llm/pricing";
import { callAnthropicTools } from "@/lib/llm/providers/anthropic-tools";
import type { ChatMessage } from "@/lib/llm/providers/openai-tools";

afterEach(() => vi.unstubAllGlobals());

describe("parseChatChoice", () => {
  it("accepts only the whitelist; anything else is regular + auto", () => {
    expect(parseChatChoice("advanced", "deepest")).toEqual({ model: "advanced", depth: "deepest" });
    expect(parseChatChoice("opus", "max")).toEqual({ model: "regular", depth: "auto" });
    expect(parseChatChoice(undefined, 5)).toEqual({ model: "regular", depth: "auto" });
  });
});

describe("turnSetup", () => {
  const env = {};
  const row = (m: "regular" | "advanced", d: "auto" | "fast" | "deep" | "deepest") => turnSetup({ model: m, depth: d }, "anthropic", env);
  it("regular + auto changes nothing: no override, ceiling $0.25", () => {
    expect(row("regular", "auto")).toEqual({ model: "regular", depth: "auto", ceilingMicros: 250_000 });
    expect(row("regular", "fast")).toEqual({ model: "regular", depth: "fast", ceilingMicros: 250_000 });
  });
  it("tokens, timeout and ceiling per choice", () => {
    expect(row("regular", "deep")).toMatchObject({ maxOutputTokens: 6000, timeoutMs: 110_000, ceilingMicros: 250_000 });
    expect(row("regular", "deepest")).toMatchObject({ maxOutputTokens: 12_000, timeoutMs: 110_000, ceilingMicros: 500_000 });
    expect(row("advanced", "auto")).toMatchObject({ maxOutputTokens: 4000, timeoutMs: 110_000, ceilingMicros: 1_250_000 });
    expect(row("advanced", "fast")).toMatchObject({ timeoutMs: 110_000, ceilingMicros: 1_250_000 });
    expect(row("advanced", "fast").maxOutputTokens).toBeUndefined();
    expect(row("advanced", "deepest")).toMatchObject({ maxOutputTokens: 12_000, ceilingMicros: 1_250_000 });
  });
  it("the advanced ceiling has its own env var and the regular one is untouched", () => {
    const s = turnSetup({ model: "advanced", depth: "auto" }, "anthropic", { ASSISTANT_ADVANCED_TURN_CEILING_USD: "2", ASSISTANT_TURN_CEILING_USD: "0.1" });
    expect(s.ceilingMicros).toBe(2_000_000);
    expect(turnSetup({ model: "regular", depth: "deepest" }, "anthropic", { ASSISTANT_TURN_CEILING_USD: "0.1" }).ceilingMicros).toBe(200_000);
  });
  it("a chat that does not run on Anthropic ignores both choices", () => {
    expect(turnSetup({ model: "advanced", depth: "deepest" }, "gemini", env)).toEqual({ model: "regular", depth: "auto", ceilingMicros: 250_000 });
  });
});

describe("model and effort per call", () => {
  const sonnet = { provider: "anthropic" as const, model: "claude-sonnet-5-5" };
  it("advanced swaps in Opus on Anthropic only", () => {
    expect(modelFor({ model: "advanced" }, sonnet).model).toBe(ADVANCED_MODEL);
    expect(modelFor({ model: "regular" }, sonnet)).toBe(sonnet);
    const oa = { provider: "openai" as const, model: "gpt-6.1-sol" };
    expect(modelFor({ model: "advanced" }, oa)).toBe(oa);
  });
  it("auto keeps today's logic; the other depths are fixed", () => {
    const base = { provider: "anthropic", resolved: "medium" as const, state: EMPTY_STATE };
    expect(effortForTurn("auto", { ...base, message: "hi" })).toBe("medium");
    expect(effortForTurn("auto", { ...base, message: "plan a route without stairs, avoid kids, shade" })).toBe("high");
    expect(effortForTurn("auto", { ...base, message: "plan a route without stairs, avoid kids, shade", env: { LLM_REASONING_EFFORT_T3: "low" } })).toBe("medium");
    expect(effortForTurn("fast", { ...base, message: "hi" })).toBe("low");
    expect(effortForTurn("deep", { ...base, message: "hi" })).toBe("high");
    expect(effortForTurn("deepest", { ...base, message: "hi" })).toBe("xhigh");
  });
  it("a call that fell back to OpenAI never gets xhigh", () => {
    expect(effortForTurn("deepest", { provider: "openai", resolved: "low", message: "hi", state: EMPTY_STATE })).toBe("high");
  });
});

describe("env effort keeps its behaviour", () => {
  it("existing values and defaults are unchanged", () => {
    expect(resolveReasoningEffort(3, "claude-sonnet-5-5", {})).toBe("medium");
    expect(resolveReasoningEffort(3, "claude-sonnet-5-5", { LLM_REASONING_EFFORT: "high" })).toBe("high");
    expect(resolveReasoningEffort(3, "claude-sonnet-5-5", { LLM_REASONING_EFFORT: "bogus" })).toBe("medium");
  });
});

describe("pricing and transport", () => {
  it("Opus 5.5 is counted at its real price, not the unknown-model floor", () => {
    expect(estimateCostMicros("claude-opus-5-5", 1_000_000, 1_000_000)).toBe(24_000_000);
  });
  it("xhigh reaches the API as output_config.effort, with no thinking field and no forced tool_choice", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    const fn = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 }));
    vi.stubGlobal("fetch", fn);
    await callAnthropicTools({ model: ADVANCED_MODEL, messages: [{ role: "user", content: "x" } as ChatMessage], tools: [], maxOutputTokens: 12_000, signal: new AbortController().signal, reasoningEffort: "xhigh" });
    const body = JSON.parse((fn.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.model).toBe(ADVANCED_MODEL);
    expect(body.output_config).toEqual({ effort: "xhigh" });
    expect(body.max_tokens).toBe(12_000);
    expect(body.thinking).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    vi.unstubAllEnvs();
  });
});

describe("runAssistantTurn request", () => {
  const run = async (extra: Record<string, unknown>) => {
    const calls: Array<{ model: string; maxOutputTokens: number; reasoningEffort?: string; signal: AbortSignal }> = [];
    const call = vi.fn(async (r: (typeof calls)[number]) => {
      calls.push(r);
      return { content: "a reply that is long enough to count", toolCalls: [], inTok: 10, outTok: 10 };
    });
    await runAssistantTurn(
      { summary: null, history: [{ role: "user", content: "hi" }], state: EMPTY_STATE, choice: { provider: "anthropic", model: "claude-sonnet-5-5" }, effort: "medium", ...extra },
      { call: call as never },
    );
    return calls[0];
  };
  it("with no choice it sends exactly today's request: model, effort, 2000 tokens", async () => {
    const r = await run({});
    expect(r).toMatchObject({ model: "claude-sonnet-5-5", maxOutputTokens: 2000, reasoningEffort: "medium" });
  });
  it("passes the chosen model, effort and token cap through", async () => {
    const r = await run({ choice: { provider: "anthropic", model: ADVANCED_MODEL }, effort: "xhigh", maxOutputTokens: 12_000, costCeilingMicros: 1_250_000 });
    expect(r).toMatchObject({ model: ADVANCED_MODEL, maxOutputTokens: 12_000, reasoningEffort: "xhigh" });
  });
});
