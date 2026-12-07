import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { EMPTY_STATE } from "@/lib/assistant/state";
import { runAssistantTurn } from "@/lib/assistant/turn";
import { callAnthropicTools, toAnthropicMessages } from "@/lib/llm/providers/anthropic-tools";
import type { ChatMessage } from "@/lib/llm/providers/openai-tools";

describe("the digest joins the cached prompt prefix as data (D6)", () => {
  beforeEach(() => vi.stubEnv("ANTHROPIC_API_KEY", "test-key"));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("a user message marked for the cache gets one breakpoint on its own text block; it stays a user message", () => {
    const messages: ChatMessage[] = [
      { role: "system", content: "SYS" },
      { role: "user", content: "BACKGROUND", cache: true },
      { role: "user", content: "hello" },
    ];
    const { system, messages: out } = toAnthropicMessages(messages);
    expect(system).toBe("SYS");
    expect(out).toHaveLength(1);
    expect(out[0].content).toEqual([
      { type: "text", text: "BACKGROUND", cache_control: { type: "ephemeral" } },
      { type: "text", text: "hello" },
    ]);
  });

  it("the request has two breakpoints (system, background) and the digest text is not in the system block", async () => {
    const fn = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 }));
    vi.stubGlobal("fetch", fn);
    const call = (req: Parameters<typeof callAnthropicTools>[0]) => callAnthropicTools(req);
    await runAssistantTurn(
      { summary: null, history: [{ role: "user", content: "hello" }], state: EMPTY_STATE, choice: { provider: "anthropic", model: "claude-sonnet-5-5" }, historyNote: "Recent walks (newest first):\n- Old Port, 1 of 2 stops reached" },
      { call },
    );
    const body = JSON.parse((fn.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(JSON.stringify(body.system)).not.toContain("Old Port");
    expect(JSON.stringify(body.system)).toContain("cache_control");
    const first = body.messages[0];
    expect(first.role).toBe("user");
    expect(first.content[0].cache_control).toEqual({ type: "ephemeral" });
    expect(first.content[0].text).toContain('<data source="history">');
    expect(JSON.stringify(body).match(/cache_control/g)).toHaveLength(2);
  });
});
