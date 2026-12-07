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
const { runOfferTurn } = vi.hoisted(() => ({
  runOfferTurn: vi.fn(async (input: { state: unknown }) => ({ reply: "built", state: input.state, billedMicros: 0 })),
}));
vi.mock("@/lib/assistant/offer-turn", async (orig) => ({ ...(await orig<typeof import("@/lib/assistant/offer-turn")>()), runOfferTurn }));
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

describe("B1: ordinary planning sentences are not misread", () => {
  it.each([
    "a cafe within 5 minutes of me",
    "בית קפה עד 10 דקות ממני ואז הליכה ארוכה",
    "רק תעצור 20 דקות בבית קפה",
    "עד שעה 8",
    "be home by 8",
    "a 20 minute stop for coffee",
  ])("%s sets no time limit", async (words) => {
    await post(words);
    expect(lastInput().state.params.timeMinutes).toBeUndefined();
    expect(lastInput().turnNote).not.toContain("time limit");
  });
  it.each([
    ["תבנה לי מסלול של שעתיים", 120],
    ["a 2 hour walk", 120],
    ["שעה וחצי הליכה", 90],
    ["I have 45 minutes", 45],
  ])("%s sets %i minutes", async (words, minutes) => {
    await post(words as string);
    expect(lastInput().state.params.timeMinutes).toBe(minutes);
  });
  it("a question that starts with why sets no kind; a statement still does", async () => {
    await post("why no park?");
    expect(lastInput().state.exclude).toBeUndefined();
    await post("למה אין מוזיאון?");
    expect(lastInput().state.exclude).toBeUndefined();
    await post("בלי גנים");
    expect(lastInput().state.exclude?.categories).toEqual(["park"]);
  });
  it("tells the model the words may be repaired with set_walk_params", async () => {
    await post("יש לי חצי שעה");
    expect(lastInput().turnNote).toContain("set_walk_params");
  });
});

describe("B3: a tap on a chip builds from the offer's own start", () => {
  const offerOrigin = { lat: 32.519, lng: 34.946 };
  const offer = { origin: offerOrigin, options: [{ label: "Start now anyway", stopIds: ["c1"], walkKm: 2, totalMin: 50 }] };
  const tapOrigin = () => (runOfferTurn.mock.calls.at(-1)![0] as { state: { origin: unknown } }).state.origin;
  beforeEach(() => {
    runOfferTurn.mockClear();
    chatState = { origin: offerOrigin, params: {}, limitsSettled: true, chosen: ["c1"], offer, candidates: [{ id: "c1", name: "A", coordinates: { lat: 32.52, lng: 34.95 }, category: "park", placeId: "g1" }] };
  });
  it("a phone's GPS moved 100 m (the old limit was 50 m): the chip's own start is used", async () => {
    await post("Start now anyway", { origin: { lat: 32.5199, lng: 34.946 }, originHere: true, chip: true });
    expect(tapOrigin()).toEqual(offerOrigin);
  });
  it("a walker who really moved (about 1 km) keeps today's behaviour: planned from where they are", async () => {
    const far = { lat: 32.528, lng: 34.946 };
    await post("Start now anyway", { origin: far, originHere: true, chip: true });
    expect(tapOrigin()).toEqual(far);
  });
  it("typed words that are not a chip keep the sent start", async () => {
    await post("something else", { origin: { lat: 32.5199, lng: 34.946 } });
    expect(runOfferTurn).not.toHaveBeenCalled();
    expect((runAssistantTurn.mock.calls.at(-1)![0] as { state: { origin: unknown } }).state.origin).toEqual({ lat: 32.5199, lng: 34.946 });
  });
});

describe("B8: the walker's words about the shape", () => {
  const defaultLoop = { endDistanceKm: 0, noRepeat: true, appLoop: true };
  const params = () => lastInput().state.params as Record<string, unknown>;
  beforeEach(() => {
    chatState = { origin, params: defaultLoop, noRepeatFromLoop: true, limitsSettled: true, chosen: [], candidates: [] };
  });
  it("'לא מעגלי' takes the default loop off and keeps it off", async () => {
    await post("לא מעגלי");
    expect(params().noLoop).toBe(true);
    expect(params().endDistanceKm).toBeUndefined();
    expect(params().appLoop).toBeUndefined();
    expect(params().noRepeat).toBeUndefined();
    expect(lastInput().turnNote).toContain("not a loop");
  });
  it("'not a loop' in English, and 'one way', do the same", async () => {
    for (const words of ["not a loop please", "I want it one way"]) {
      chatState = { ...chatState, params: defaultLoop, noRepeatFromLoop: true };
      await post(words);
      expect(params().noLoop, words).toBe(true);
    }
  });
  it("it stays off in the chat: the next message keeps noLoop, and a loop asked for later clears it", async () => {
    chatState = { origin, params: { noLoop: true }, chosen: [], candidates: [] };
    await post("add a cafe");
    expect(params().noLoop).toBe(true);
    await post("make it a loop");
    expect(params().noLoop).toBeUndefined();
    expect(params().endDistanceKm).toBe(0);
  });
  it("a loop the walker asks for is theirs: strict, no longer the app's default", async () => {
    await post("make it circular");
    expect(params().appLoop).toBeUndefined();
    expect(params().endDistanceKm).toBe(0);
  });
  it("'no street twice' from the walker makes the no-repeat theirs too", async () => {
    await post("בלי לחזור על אותו רחוב פעמיים");
    expect(params().appLoop).toBeUndefined();
  });
  it("a limits box answer with an end distance replaces the default loop", async () => {
    await post("הנה", { limits: { endDistanceKm: 3 }, chip: true });
    expect(params().endDistanceKm).toBe(3);
    expect(params().appLoop).toBeUndefined();
    expect(params().noRepeat).toBeUndefined();
  });
  it("mid-walk the words do not set the default off or on", async () => {
    await post("not a loop", { walking: true, current: { source: "walking", start: origin, stops: [{ name: "א", coordinates: origin }] } });
    expect(params().noLoop).toBeUndefined();
  });
});
