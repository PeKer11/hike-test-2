/** Stability part B: what the server itself reads from the walker's typed words, before any model runs. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(), getDirections: vi.fn() }));
vi.mock("@/lib/api/google-places-client", () => ({ googlePlacesAvailable: () => false, searchTextPlaces: vi.fn(async () => []), searchNearbyPlaces: vi.fn(async () => []) }));

const { runAssistantTurn } = vi.hoisted(() => ({
  runAssistantTurn: vi.fn(async (input: { state: unknown }) => ({ reply: "בסדר", state: input.state, billedMicros: 1 })),
}));
vi.mock("@/lib/preferences/fact-store", () => ({ getStandingFacts: async () => [], learnFactsFromText: async () => ({ facts: [], contradictions: [] }) }));
vi.mock("@/lib/preferences/consent", () => ({ hasLearningConsent: async () => true }));
vi.mock("@/lib/llm/llm-client", () => ({ runMeteredTurn: async (_c: unknown, _t: unknown, fn: (c: unknown, e: unknown) => Promise<{ value: unknown }>) => (await fn({ provider: "openai", model: "m" }, undefined)).value }));
vi.mock("@/lib/assistant/turn", async (orig) => ({ ...(await orig<typeof import("@/lib/assistant/turn")>()), runAssistantTurn }));

let chatState: Record<string, unknown> = {};
function chain(table: string) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit", "range", "update", "delete", "in", "gte", "insert", "upsert"]) c[m] = () => c;
  const result = () => (table === "assistant_chats" ? { data: { id: "chat1", summary: null, summarized_count: 0, state: chatState }, error: null } : { data: [], error: null });
  c.single = async () => result();
  c.maybeSingle = async () => result();
  c.then = (resolve: (v: unknown) => void) => resolve(result());
  return c;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: (t: string) => chain(t) }) }));

import { POST } from "@/app/api/assistant/route";

const origin = { lat: 32.5, lng: 34.9 };
const post = (message: string, extra: Record<string, unknown> = {}) =>
  POST(new Request("http://localhost/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.7" }, body: JSON.stringify({ message, chatId: "chat1", origin, ...extra }) }));
const lastInput = () => runAssistantTurn.mock.calls.at(-1)![0] as { state: { params: Record<string, unknown>; exclude?: { categories: string[] }; timeSetThisTurn?: boolean }; turnNote: string };

beforeEach(() => {
  runAssistantTurn.mockClear();
  chatState = { origin, params: {}, chosen: [], candidates: [] };
});

describe("B1: the server reads the time limit and the 'no X' kinds from typed words", () => {
  it("sets the time limit and tells the model", async () => {
    await post("יש לי חצי שעה");
    const input = lastInput();
    expect(input.state.params.timeMinutes).toBe(30);
    expect(input.state.timeSetThisTurn).toBe(true);
    expect(input.turnNote).toContain("time limit 30 min");
  });
  it("a later limit replaces an earlier one", async () => {
    chatState = { ...chatState, params: { timeMinutes: 90 }, limitsSettled: true };
    await post("I only have 45 minutes");
    expect(lastInput().state.params.timeMinutes).toBe(45);
  });
  it("sets the kinds the walker does not want", async () => {
    chatState = { ...chatState, exclude: { categories: ["museum"], placeIds: [] } };
    await post("בלי גנים");
    const input = lastInput();
    expect(input.state.exclude?.categories.sort()).toEqual(["museum", "park"]);
    expect(input.turnNote).toContain("no park");
  });
  it("words of a tapped chip set nothing", async () => {
    await post("יש לי חצי שעה", { chip: true });
    expect(lastInput().state.params.timeMinutes).toBeUndefined();
    expect(lastInput().turnNote).not.toContain("time limit");
  });
  it("mid-walk the plan ops read them, not this", async () => {
    const start = origin;
    await post("יש לי חצי שעה", { walking: true, current: { source: "walking", start, stops: [{ name: "א", coordinates: start }] } });
    expect(lastInput().state.params.timeMinutes).not.toBe(30);
  });
});
