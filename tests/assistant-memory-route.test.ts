/** R6-4: the planner route never saves a fact on its own; it returns the proposal, and walked places steer find_nearby. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(), getDirections: vi.fn() }));
vi.mock("@/lib/api/google-places-client", () => ({ googlePlacesAvailable: () => false, searchTextPlaces: vi.fn(async () => []), searchNearbyPlaces: vi.fn(async () => []) }));

const { learnFactsFromText, runAssistantTurn } = vi.hoisted(() => ({
  learnFactsFromText: vi.fn(async () => ({ facts: [], contradictions: [] })),
  runAssistantTurn: vi.fn(async (input: { state: unknown }) => ({ reply: "בסדר", state: input.state, remembered: ["vegetarian"], proposedMemory: [{ kind: "fact", text: "vegetarian" }], billedMicros: 1 })),
}));
vi.mock("@/lib/preferences/fact-store", () => ({ getStandingFacts: async () => [], learnFactsFromText }));
vi.mock("@/lib/preferences/consent", () => ({ hasLearningConsent: async () => true }));
vi.mock("@/lib/llm/llm-client", () => ({ runMeteredTurn: async (_c: unknown, _t: unknown, fn: (c: unknown, e: unknown) => Promise<{ value: unknown }>) => (await fn({ provider: "openai", model: "m" }, undefined)).value }));
vi.mock("@/lib/assistant/turn", async (orig) => ({ ...(await orig<typeof import("@/lib/assistant/turn")>()), runAssistantTurn }));

const rowsFor: Record<string, unknown> = {};
function chain(table: string) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit", "range", "update", "delete", "in", "gte", "insert", "upsert"]) c[m] = () => c;
  const result = () => (table === "assistant_chats" ? { data: { id: "chat1", summary: null, summarized_count: 0, state: { origin: { lat: 32.5, lng: 34.9 }, limitsSettled: true, params: {}, chosen: ["c1"], candidates: [{ id: "c1", name: "גן", coordinates: { lat: 32.5, lng: 34.95 }, category: "park", placeId: "g1" }] } }, error: null } : { data: rowsFor[table] ?? [], error: null });
  c.single = async () => result();
  c.maybeSingle = async () => result();
  c.then = (resolve: (v: unknown) => void) => resolve(result());
  return c;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: (t: string) => chain(t) }) }));

import { POST } from "@/app/api/assistant/route";
import { defaultTurnLock } from "@/lib/llm/turn-lock";

const post = (message: string, extra: Record<string, unknown> = {}) =>
  POST(new Request("http://localhost/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.7" }, body: JSON.stringify({ message, ...extra }) }));

beforeEach(() => {
  learnFactsFromText.mockClear();
  runAssistantTurn.mockClear();
  rowsFor.walked_places = [
    { id: "w1", source: "google", place_ref: "gp-1", label: null, walked_on: null, created_at: new Date().toISOString() },
    { id: "w2", source: "area", place_ref: "גן מאיר", label: "גן מאיר", walked_on: null, created_at: new Date().toISOString() },
  ];
});

describe("POST /api/assistant memory (R6-4)", () => {
  it("does not save a fact on its own and hands the proposal to the walker", async () => {
    const res = await post("אני צמחוני");
    const body = await res.json();
    expect(learnFactsFromText).not.toHaveBeenCalled();
    expect(body.proposedMemory).toEqual([{ kind: "fact", text: "vegetarian" }]);
  });

  it("walked places go into avoid and the memory note, never into the walk's params", async () => {
    await post("תציע עוד גן");
    const input = runAssistantTurn.mock.calls[0][0] as { state: { avoid: { placeIds: string[] }; params: Record<string, unknown> }; memoryNote: string };
    expect(input.state.avoid.placeIds).toContain("gp-1");
    expect(input.memoryNote).toContain("גן מאיר");
    expect(JSON.stringify(input.state.params)).not.toContain("גן מאיר");
  });
});

describe("POST /api/assistant: words that preset the route's shape (review M2)", () => {
  it("'no street twice' alone on a one-way walk sets no_repeat and no loop", async () => {
    await post("בלי לחזור על אותו רחוב פעמיים");
    const input = runAssistantTurn.mock.calls[0][0] as { state: { params: Record<string, unknown> }; turnNote: string };
    expect(input.state.params.endDistanceKm).toBeUndefined();
    expect(input.state.params.noRepeat).toBe(true);
    expect(input.turnNote).toContain("Set from the walker's words this turn: no street twice");
    expect(input.turnNote).not.toContain("this turn: loop");
  });
});

describe("POST /api/assistant mid-walk (review M3)", () => {
  const start = { lat: 32.519, lng: 34.946 };
  const current = { source: "walking", start, stops: [{ name: "הפלאפל", coordinates: { lat: 32.519, lng: 34.9556 } }] };
  it("hands the walk's start to the tools as where a loop closes", async () => {
    await post("תוסיף בית קפה", { walking: true, origin: { lat: 32.519, lng: 34.9492 }, current });
    const input = runAssistantTurn.mock.calls[0][0] as { state: { loopHome?: unknown } };
    expect(input.state.loopHome).toEqual(start);
  });
  it("and not before the walk", async () => {
    await post("תוסיף בית קפה", { origin: start, current: { ...current, source: "plan" } });
    const input = runAssistantTurn.mock.calls[0][0] as { state: { loopHome?: unknown } };
    expect(input.state.loopHome).toBeUndefined();
  });
});

describe("POST /api/assistant: a shape turn takes the turn lock (review nit)", () => {
  it("while another turn of this walker runs, 'make it circular' waits like any message", async () => {
    const token = await defaultTurnLock().acquire("assistant:u1", 10_000);
    try {
      const res = await post("עכשיו אני רוצה שיהיה מעגלי", { chatId: "chat-busy" });
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("busy");
    } finally {
      await defaultTurnLock().release("assistant:u1", token as string);
    }
  });
});

describe("POST /api/assistant: heading back mid-walk presets no loop (re-review MUST 2)", () => {
  it.each(["take me back to where I started", "אני עייף רוצה לחזור לנקודת ההתחלה"])("%s", async (message) => {
    const start = { lat: 32.519, lng: 34.946 };
    await post(message, { walking: true, origin: start, current: { source: "walking", start, stops: [{ name: "א", coordinates: start }] } });
    const input = runAssistantTurn.mock.calls[0][0] as { state: { params: Record<string, unknown> }; turnNote: string };
    expect(input.state.params.endDistanceKm).toBeUndefined();
    expect((input as unknown as { turnNote: string }).turnNote).not.toContain("Set from the walker's words");
  });
});

describe("POST /api/assistant: the shape turn's lock (re-review SHOULD 7)", () => {
  it("is held as long as a model turn's", async () => {
    const acquire = vi.spyOn(defaultTurnLock(), "acquire");
    await post("עכשיו אני רוצה שיהיה מעגלי", { chatId: "chat-ttl" });
    expect(acquire).toHaveBeenCalledWith("assistant:u1", 150_000);
    acquire.mockRestore();
  });
  it("Stop pressed while it runs: nothing is answered or saved", async () => {
    const cancelled = vi.spyOn(defaultTurnLock(), "isCancelled").mockResolvedValue(true);
    const res = await post("עכשיו אני רוצה שיהיה מעגלי", { chatId: "chat-stop" });
    expect(res.status).toBe(499);
    cancelled.mockRestore();
  });
});

describe("POST /api/assistant: per-turn values are not stored (re-review SHOULD 4)", () => {
  it("the answer's state carries neither the remembered facts nor the loop home", async () => {
    const body = await (await post("תציע גן")).json();
    expect(body.state).not.toHaveProperty("knownFacts");
    expect(body.state).not.toHaveProperty("loopHome");
  });
});

describe("POST /api/assistant: the app's button says the main attraction type as data", () => {
  type Input = { state: { params: { theme?: { kinds: string[]; only: boolean } } }; turnNote: string; memoryNote: string };
  const input = () => runAssistantTurn.mock.calls[0][0] as unknown as Input;

  it("sets the rule whatever the words are, as an instruction and not as data", async () => {
    await post("תביא טיול בסביבה כיפי", { primary: ["food_markets"] });
    // Preferred, not absolute: absolute is the walker's own switch, or the word "only".
    expect(input().state.params.theme).toMatchObject({ only: false });
    expect(input().turnNote).toContain("main attraction types are set");
    expect(input().memoryNote).not.toContain("main attraction type");
  });

  it("with another kind in the words, the theme leads but is not alone", async () => {
    await post("ותוסיף גם פארק", { primary: ["food_markets"] });
    expect(input().state.params.theme).toMatchObject({ only: false });
  });

  it("ignores unknown ids, and [] removes it even when the words name food", async () => {
    await post("תוסיף עוד מקום", { primary: ["casino"] });
    expect(input().state.params.theme).toBeUndefined();
    runAssistantTurn.mockClear();
    await post("טיול אוכל ושווקים", { primary: [] });
    expect(input().state.params.theme).toBeUndefined();
  });
});
