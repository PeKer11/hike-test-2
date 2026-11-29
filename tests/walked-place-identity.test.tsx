/** Review M4 / S10: a Google place stays known as Google (by its id alone) wherever it travels; anything else is a map point. */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseCurrentWalk, seedCurrentWalk } from "@/lib/assistant/current-walk";
import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { runTool } from "@/lib/assistant/tools";
import { useWalkChat } from "@/lib/hooks/useWalkChat";

const at = { lat: 32.5, lng: 34.9 };
const offer = async (placeId: string) => {
  const state: AssistantState = { ...EMPTY_STATE, candidates: [{ id: "c1", name: "גן מאיר", coordinates: at, category: "park", placeId }] };
  return (await runTool("remember_walked_place", JSON.stringify({ candidate_id: "c1" }), state)).proposedMemory;
};

describe("remember_walked_place (S10)", () => {
  it("a Google place is offered by its id", async () => {
    expect(await offer("ChIJabc")).toMatchObject({ source: "google", placeRef: "ChIJabc" });
  });
  it.each(["walk:32.50000,34.90000", "via:הנדיב", ""])("a candidate with no Google id (%s) is a map point", async (placeId) => {
    expect(await offer(placeId)).toMatchObject({ source: "osm", placeRef: "32.5000,34.9000", text: "גן מאיר" });
  });
});

describe("the walk on the map keeps a stop's Google id", () => {
  it("a Google id sent with a stop becomes the candidate's id; anything else does not", () => {
    const walk = parseCurrentWalk({ source: "walking", start: at, stops: [{ name: "א", coordinates: at, placeId: "ChIJabc" }, { name: "ב", coordinates: { lat: 32.6, lng: 34.9 }, placeId: "via:x y" }] })!;
    const ids = seedCurrentWalk({ ...EMPTY_STATE }, walk).candidates.map((c) => c.placeId);
    expect(ids).toEqual(["ChIJabc", "walk:32.60000,34.90000"]);
  });
});

describe("a place picked in What's around during a walk", () => {
  it("keeps its Google id on the add card", () => {
    const ctx = { stops: [], amenities: [], position: at };
    const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, getContext: () => ctx, onAction: vi.fn() }));
    act(() => result.current.propose({ name: "קפה", coordinates: at, placeId: "ChIJq1" }));
    const action = result.current.messages[0].actions[0] as { adds: Array<{ placeId?: string }> };
    expect(action.adds[0].placeId).toBe("ChIJq1");
  });
});

describe("the remember tool can say what a fact replaces (review S4)", () => {
  it("carries it on the offer", async () => {
    const r = await runTool("remember", JSON.stringify({ fact: "אוכל בשר", replaces: "צמחוני" }), { ...EMPTY_STATE, knownFacts: ["צמחוני"] });
    expect(r.proposedMemory).toEqual({ kind: "fact", text: "אוכל בשר", replaces: "צמחוני" });
  });
});
