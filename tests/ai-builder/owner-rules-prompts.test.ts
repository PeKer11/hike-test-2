import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/google-places-client", () => ({ searchTextPlaces: vi.fn(), searchNearbyPlaces: vi.fn(), categoryOfGooglePlace: () => "other" }));

import { ownerRulesBlock } from "@/lib/ai-builder/owner-rules";
import { EMPTY_STATE } from "@/lib/assistant/state";
import { runAssistantTurn } from "@/lib/assistant/turn";
import { runWalkTurn } from "@/lib/assistant/walk-turn";

afterEach(() => vi.unstubAllEnvs());

const reply = { content: "ok", toolCalls: [], inTok: 1, outTok: 1 };
const choice = { provider: "openai", model: "gpt-6.1-sol" } as never;

async function systems() {
  const a = vi.fn().mockResolvedValue(reply);
  await runAssistantTurn({ summary: null, history: [{ role: "user", content: "hi" }], state: { ...EMPTY_STATE }, choice }, { call: a as never });
  const w = vi.fn().mockResolvedValue(reply);
  await runWalkTurn({ history: [{ role: "user", content: "hi" }], position: { lat: 32, lng: 34 }, stops: [], choice }, w as never);
  return [a.mock.calls[0][0].messages[0].content as string, w.mock.calls[0][0].messages[0].content as string];
}

describe("owner rules in the chat prompts", () => {
  it("are absent with the flag off and present with it on", async () => {
    vi.stubEnv("OWNER_RULES_PROMPT", "");
    for (const s of await systems()) expect(s).not.toContain("Owner rules (v");
    vi.stubEnv("OWNER_RULES_PROMPT", "1");
    for (const s of await systems()) expect(s).toContain(ownerRulesBlock());
  });
});
