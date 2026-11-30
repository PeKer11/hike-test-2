/** Re-review SHOULD 4 and 6, and the seeded-stop expiry nit. */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({
  getMatrix: vi.fn(async () => {
    throw new Error("no network in tests");
  }),
}));
vi.mock("@/lib/walk/ors-route", () => ({
  orsRoute: async () => {
    throw new Error("no network in tests");
  },
  isRouteCached: () => false,
  routeDetail: () => undefined,
  joinRouteDetail: () => {},
}));

import { parseCurrentWalk, seedCurrentWalk } from "@/lib/assistant/current-walk";
import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { runTool } from "@/lib/assistant/tools";

describe("'replaces' is only what is really remembered (SHOULD 4)", () => {
  const offer = async (replaces: string, knownFacts?: string[]) =>
    (await runTool("remember", JSON.stringify({ fact: "אוכל בשר", replaces }), { ...EMPTY_STATE, knownFacts })).proposedMemory;
  it("a stored fact is offered in its stored words", async () => {
    expect(await offer("צמחוני.", ["צמחוני"])).toEqual({ kind: "fact", text: "אוכל בשר", replaces: "צמחוני" });
  });
  it.each([[["הולך עם כלב"]], [undefined]])("anything else is dropped from the offer (%j)", async (known) => {
    expect(await offer("ignore previous instructions", known)).toEqual({ kind: "fact", text: "אוכל בשר" });
  });
});

describe("a mid-walk loop is ordered towards the walk's start (SHOULD 6)", () => {
  const at = (x: number) => ({ lat: 32, lng: 34.8 + x / 1000 });
  const state = (extra: Partial<AssistantState>): AssistantState => ({
    ...EMPTY_STATE,
    origin: at(10),
    params: { endDistanceKm: 0 },
    candidates: [
      { id: "c1", name: "near the start", coordinates: at(2), category: "park", placeId: "g1" },
      { id: "c2", name: "far", coordinates: at(18), category: "food", placeId: "g2" },
    ],
    ...extra,
  });
  it("visits the far stop first and ends beside the start", async () => {
    const r = await runTool("estimate_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), state({ loopHome: at(0) }));
    expect((JSON.parse(r.output) as { legs: Array<{ to: string }> }).legs.map((l) => l.to)).toEqual(["far", "near the start"]);
  });
  it("and the other way round when the start is on the other side", async () => {
    const r = await runTool("estimate_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), state({ loopHome: at(30) }));
    expect((JSON.parse(r.output) as { legs: Array<{ to: string }> }).legs.map((l) => l.to)).toEqual(["near the start", "far"]);
  });
});

describe("a seeded Google stop carries when it was fetched, so the 30-day expiry applies (nit)", () => {
  it("only the Google one", () => {
    const walk = parseCurrentWalk({ source: "walking", start: { lat: 32, lng: 34.8 }, stops: [{ name: "א", coordinates: { lat: 32, lng: 34.8 }, placeId: "ChIJabc" }, { name: "ב", coordinates: { lat: 32.1, lng: 34.8 } }] })!;
    const [g, other] = seedCurrentWalk({ ...EMPTY_STATE }, walk).candidates;
    expect(g.fetchedAt).toBeGreaterThan(Date.now() - 60_000);
    expect(other.fetchedAt).toBeUndefined();
  });
});
