/** /api/assistant: the walker's model + depth choice reaches the turn, and a refused reservation falls back once. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(), getDirections: vi.fn() }));
vi.mock("@/lib/api/google-places-client", () => ({ googlePlacesAvailable: () => false, searchTextPlaces: vi.fn(async () => []), searchNearbyPlaces: vi.fn(async () => []) }));
vi.mock("@/lib/preferences/fact-store", () => ({ getStandingFacts: async () => [], learnFactsFromText: async () => ({ facts: [], contradictions: [] }) }));
vi.mock("@/lib/preferences/consent", () => ({ hasLearningConsent: async () => true }));

const { runAssistantTurn, metered } = vi.hoisted(() => ({
  runAssistantTurn: vi.fn(async (input: { state: unknown }) => ({ reply: "בסדר", state: input.state, billedMicros: 1 })),
  metered: { refuseAbove: Infinity, reserves: [] as number[], fnRan: 0, billedThenRefuse: false },
}));
vi.mock("@/lib/llm/llm-client", async () => {
  const { LlmBudgetExceededError } = await import("@/lib/llm/types");
  return {
    runMeteredTurn: async (_c: unknown, _t: unknown, fn: (c: unknown, e: unknown) => Promise<{ value: unknown }>, _d: unknown, guard: { reserveMicros: number }) => {
      metered.reserves.push(guard.reserveMicros);
      if (guard.reserveMicros > metered.refuseAbove) throw new LlmBudgetExceededError("user");
      metered.fnRan += 1;
      return (await fn({ provider: "anthropic", model: "claude-sonnet-5-5" }, "medium")).value;
    },
  };
});
vi.mock("@/lib/assistant/turn", async (orig) => ({ ...(await orig<typeof import("@/lib/assistant/turn")>()), runAssistantTurn }));

function chain(table: string) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit", "range", "update", "delete", "in", "gte", "insert", "upsert"]) c[m] = () => c;
  const result = () => (table === "assistant_chats" ? { data: { id: "chat1", summary: null, summarized_count: 0, state: { origin: { lat: 32.5, lng: 34.9 }, params: {}, chosen: [], candidates: [] } }, error: null } : { data: [], error: null });
  c.single = async () => result();
  c.maybeSingle = async () => result();
  c.then = (resolve: (v: unknown) => void) => resolve(result());
  return c;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: (t: string) => chain(t) }) }));

import { POST } from "@/app/api/assistant/route";

let n = 0;
const post = (message: string, extra: Record<string, unknown> = {}) =>
  POST(new Request("http://localhost/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `203.0.113.${(n += 1)}` }, body: JSON.stringify({ message, chatId: "chat1", origin: { lat: 32.5, lng: 34.9 }, ...extra }) }));
type Input = { choice: { model: string }; effort: string; maxOutputTokens?: number; timeoutMs?: number; costCeilingMicros: number };
const lastInput = () => runAssistantTurn.mock.calls.at(-1)![0] as unknown as Input;

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  runAssistantTurn.mockClear();
  Object.assign(metered, { refuseAbove: Infinity, reserves: [], fnRan: 0 });
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("model and depth choice in the plan chat", () => {
  it("no choice sends today's request", async () => {
    await post("hello");
    expect(lastInput()).toMatchObject({ choice: { model: "claude-sonnet-5-5" }, effort: "medium", costCeilingMicros: 250_000 });
    expect(lastInput().maxOutputTokens).toBeUndefined();
    expect(lastInput().timeoutMs).toBeUndefined();
    expect(metered.reserves).toEqual([280_000]);
  });
  it("advanced + deepest: Opus, xhigh, 12000 tokens, 110s, the advanced ceiling", async () => {
    await post("hello", { model: "advanced", depth: "deepest" });
    expect(lastInput()).toMatchObject({ choice: { model: "claude-opus-5-5" }, effort: "xhigh", maxOutputTokens: 12_000, timeoutMs: 110_000, costCeilingMicros: 1_250_000 });
    expect(metered.reserves).toEqual([1_280_000]);
  });
  it("a bad value is the default", async () => {
    await post("hello", { model: "sonnet", depth: "max" });
    expect(lastInput()).toMatchObject({ choice: { model: "claude-sonnet-5-5" }, effort: "medium", costCeilingMicros: 250_000 });
  });
  it("logs the tier with fixed words only", async () => {
    await post("hello", { model: "advanced", depth: "deep" });
    expect(console.info).toHaveBeenCalledWith("[assistant] tier model=advanced depth=deep");
  });
  it("a refused advanced reservation answers once on regular + auto, with the line, and logs it", async () => {
    metered.refuseAbove = 300_000;
    const res = await post("hello", { model: "advanced", depth: "deep" });
    const data = await res.json();
    expect(metered.reserves).toEqual([1_280_000, 280_000]);
    expect(metered.fnRan).toBe(1);
    expect(lastInput()).toMatchObject({ choice: { model: "claude-sonnet-5-5" }, effort: "medium", costCeilingMicros: 250_000 });
    expect(data.reply).toContain("Advanced isn't available in today's allowance, so I answered with the regular model.");
    expect(console.info).toHaveBeenCalledWith("[assistant] tier model=regular depth=auto fallback=regular");
  });
  it("the line is Hebrew for a Hebrew message", async () => {
    metered.refuseAbove = 300_000;
    const data = await (await post("שלום", { model: "advanced" })).json();
    expect(data.reply).toContain("המודל המתקדם לא זמין כרגע במכסה היומית, עניתי במודל הרגיל.");
  });
  it("a refusal of the regular reservation too is the normal budget answer, no endless retry", async () => {
    metered.refuseAbove = 0;
    const res = await post("hello", { model: "advanced" });
    expect(res.status).toBe(429);
    expect(metered.reserves).toHaveLength(2);
    expect(runAssistantTurn).not.toHaveBeenCalled();
  });
  it("the default choice that is refused is not retried", async () => {
    metered.refuseAbove = 0;
    const res = await post("hello");
    expect(res.status).toBe(429);
    expect(metered.reserves).toHaveLength(1);
  });
  it("a chat that does not run on Anthropic ignores the choice", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("LLM_PROVIDER", "gemini");
    await post("hello", { model: "advanced", depth: "deepest" });
    expect(lastInput()).toMatchObject({ choice: { model: "claude-sonnet-5-5" }, effort: "medium", costCeilingMicros: 250_000 });
  });
});
