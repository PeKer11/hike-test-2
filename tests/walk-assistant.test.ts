import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { getUser, runWalkTurn, learnFactsFromText, hasLearningConsent } = vi.hoisted(() => ({
  getUser: vi.fn(),
  runWalkTurn: vi.fn(async (_input: unknown) => ({ reply: "ok", actions: [], remembered: ["payload"], billedMicros: 1 })),
  learnFactsFromText: vi.fn(async (..._a: unknown[]) => undefined),
  hasLearningConsent: vi.fn(async () => true),
}));
const walkedRows: unknown[] = [];
const fromTable = (_t: string) => {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "gte", "is"]) c[m] = () => c;
  c.then = (resolve: (v: unknown) => void) => resolve({ data: walkedRows, error: null });
  return c;
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser }, from: fromTable }) }));
vi.mock("@/lib/assistant/walk-turn", async (orig) => ({ WALK_SYSTEM: (await orig<typeof import("@/lib/assistant/walk-turn")>()).WALK_SYSTEM, runWalkTurn }));
vi.mock("@/lib/llm/llm-client", () => ({ runMeteredTurn: async (_c: unknown, _t: unknown, fn: (c: unknown, e: unknown) => Promise<{ value: unknown }>) => (await fn({ model: "m" }, undefined)).value }));
vi.mock("@/lib/preferences/fact-extractor", () => ({ selectFactsForPrompt: () => [] }));
vi.mock("@/lib/preferences/fact-store", () => ({ getStandingFacts: async () => [], learnFactsFromText }));
vi.mock("@/lib/preferences/consent", () => ({ hasLearningConsent }));
vi.mock("@/lib/api/places-quota", () => ({ createPlacesGate: () => ({ take: async () => true }), placesDailyCap: () => 2000 }));

import { POST } from "@/app/api/walk-assistant/route";
import { WALK_SYSTEM } from "@/lib/assistant/walk-turn";

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://x/api/walk-assistant", { method: "POST", body: JSON.stringify(body), headers }));
const base = { position: { lat: 32, lng: 34 }, history: [{ role: "user", content: "is there a bench?" }] };

beforeEach(() => {
  vi.clearAllMocks();
  process.env.LLM_OWNER_USER_IDS = "u1";
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  hasLearningConsent.mockResolvedValue(true);
});

describe("POST /api/walk-assistant", () => {
  it("rejects a position out of range and history that ends with an assistant line", async () => {
    expect((await post({ ...base, position: { lat: 999, lng: 34 } })).status).toBe(400);
    expect((await post({ ...base, history: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }] })).status).toBe(400);
    expect(runWalkTurn).not.toHaveBeenCalled();
  });

  // The fencing itself is runWalkTurn's (one "Conversation so far" block): see tests/walk-turn-plan.test.ts.
  it("passes the history clipped, ending with the walker's words", async () => {
    await post({ ...base, history: [{ role: "assistant", content: "x".repeat(900) }, { role: "user", content: "ok" }] });
    const input = runWalkTurn.mock.calls[0][0] as { history: Array<{ role: string; content: string }> };
    expect(input.history[0].content).toHaveLength(400);
    expect(input.history.at(-1)).toEqual({ role: "user", content: "ok" });
  });

  it("clamps the device's plan state: known kinds, a sane budget, short names", async () => {
    await post({ ...base, plan: { baseline: ["A", "y".repeat(200)], loop: true, budgetLeftMin: 9999, excludedCategories: ["park", "rm -rf"], excludedPlaces: [7, "Khan"], log: ["set_loop on"] } });
    const input = runWalkTurn.mock.calls[0][0] as { plan?: Record<string, unknown> };
    expect(input.plan).toEqual({ baseline: ["A", "y".repeat(80)], loop: true, budgetLeftMin: 600, excludedCategories: ["park"], excludedPlaces: ["Khan"], log: ["set_loop on"] });
  });

  it("never saves a fact on its own: the proposal goes back to the walker to confirm (R6-4)", async () => {
    runWalkTurn.mockResolvedValueOnce({ reply: "ok", proposedMemory: [{ kind: "fact", text: "צמחוני" }], remembered: ["צמחוני"], billedMicros: 1 } as never);
    const res = await post(base);
    expect(learnFactsFromText).not.toHaveBeenCalled();
    expect((await res.json()).proposedMemory).toEqual([{ kind: "fact", text: "צמחוני" }]);
  });

  it("the memory note carries the places already walked, Google ones are avoided by id, and the prompt ranks this chat above memory (R6-4)", async () => {
    walkedRows.length = 0;
    walkedRows.push(
      { id: "w1", source: "area", place_ref: "גן מאיר", label: "גן מאיר", walked_on: null, created_at: new Date().toISOString() },
      { id: "w2", source: "google", place_ref: "ChIJ1", label: null, walked_on: null, created_at: new Date().toISOString() },
    );
    await post(base);
    const input = runWalkTurn.mock.calls[0][0] as { memoryNote?: string; avoidPlaceIds?: string[] };
    expect(input.memoryNote).toContain("גן מאיר");
    expect(input.avoidPlaceIds).toEqual(["ChIJ1"]);
    expect(WALK_SYSTEM).toMatch(/Priority: the walker's newest message, then what they said earlier in this chat/);
    walkedRows.length = 0;
  });

  it("no longer takes an autoApply flag, and returns the proposal and noMatch instead of actions", async () => {
    runWalkTurn.mockResolvedValueOnce({ reply: "", proposal: { adds: [], skipStopIndexes: [0], headBack: false }, noMatch: undefined, remembered: [], billedMicros: 1 } as never);
    const res = await post({ ...base, history: [{ role: "user", content: "תוסיף שני מקומות" }], autoApply: "add" });
    expect("autoApply" in (runWalkTurn.mock.calls[0][0] as object)).toBe(false);
    expect(await res.json()).toEqual({ reply: "", proposal: { adds: [], skipStopIndexes: [0], headBack: false } });
  });

  it("passes the open proposal to the turn as clipped strings", async () => {
    await post({ ...base, pending: { adds: ["Erez Lookout", 5, "x".repeat(300)], drops: ["Old Khan"], headBack: false } });
    const input = runWalkTurn.mock.calls[0][0] as { pending?: { adds: string[]; drops: string[]; headBack: boolean } };
    expect(input.pending?.adds).toHaveLength(2);
    expect(input.pending?.adds[1].length).toBeLessThanOrEqual(80);
    expect(input.pending?.drops).toEqual(["Old Khan"]);
  });

  it("refuses an oversized body", async () => {
    expect((await post(base, { "content-length": "200000" })).status).toBe(413);
  });

  it("answers 502 {code:llm_unavailable} when the model turn fails", async () => {
    runWalkTurn.mockRejectedValueOnce(new Error("credit balance too low"));
    const res = await post(base);
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("llm_unavailable");
  });

  it("passes a walker's radius to the turn, clamped to 100-3000 m, and ignores a non-number", async () => {
    await post({ ...base, radiusM: 500 });
    expect(runWalkTurn.mock.calls.at(-1)?.[0]).toMatchObject({ radiusM: 500 });
    await post({ ...base, radiusM: 999_999 });
    expect(runWalkTurn.mock.calls.at(-1)?.[0]).toMatchObject({ radiusM: 3000 });
    await post({ ...base, radiusM: 5 });
    expect(runWalkTurn.mock.calls.at(-1)?.[0]).toMatchObject({ radiusM: 100 });
    await post({ ...base, radiusM: "500" });
    expect((runWalkTurn.mock.calls.at(-1)?.[0] as { radiusM?: number }).radiusM).toBeUndefined();
  });

  it("passes maxAdds clamped to 1-3, and nothing when it is absent or not a number", async () => {
    await post({ ...base, maxAdds: 1 });
    expect((runWalkTurn.mock.calls[0][0] as { maxAdds?: number }).maxAdds).toBe(1);
    await post({ ...base, maxAdds: 9 });
    expect((runWalkTurn.mock.calls[1][0] as { maxAdds?: number }).maxAdds).toBe(3);
    await post({ ...base, maxAdds: 0 });
    expect((runWalkTurn.mock.calls[2][0] as { maxAdds?: number }).maxAdds).toBe(1);
    await post({ ...base, maxAdds: "2" });
    expect((runWalkTurn.mock.calls[3][0] as { maxAdds?: number }).maxAdds).toBeUndefined();
    await post(base);
    expect((runWalkTurn.mock.calls[4][0] as { maxAdds?: number }).maxAdds).toBeUndefined();
  });

  it("passes explore only when it is exactly true", async () => {
    await post({ ...base, explore: true });
    expect((runWalkTurn.mock.calls[0][0] as { explore?: boolean }).explore).toBe(true);
    await post({ ...base, explore: "true" });
    expect((runWalkTurn.mock.calls[1][0] as { explore?: boolean }).explore).toBeFalsy();
  });
});
