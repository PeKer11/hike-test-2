/** The search for the chosen attraction types: what it costs, and where hidden gems come from. */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));
const searchNearbyTypes = vi.fn();
const searchTextPlaces = vi.fn();
vi.mock("@/lib/api/google-places-client", () => ({
  searchNearbyTypes: (...a: unknown[]) => searchNearbyTypes(...a),
  searchTextPlaces: (...a: unknown[]) => searchTextPlaces(...a),
  searchNearbyPlaces: vi.fn(),
}));
const fetchLittleKnown = vi.fn();
vi.mock("@/lib/places/notable", () => ({ fetchLittleKnown: (...a: unknown[]) => fetchLittleKnown(...a) }));

import { FOCUS_TYPES, type FocusType } from "@/lib/assistant/focus";
import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { runTool } from "@/lib/assistant/tools";

afterEach(() => vi.resetAllMocks());

const origin = { lat: 32.52, lng: 34.95 };
const chosen = (types: FocusType[]): AssistantState => ({ ...EMPTY_STATE, origin, limitsSettled: true, candidates: [], params: { focus: { types, strict: false, from: "chip" } } });
const little = (id: string, name: string) => ({ id, name, kind: "Spring", lat: origin.lat + 0.003, lng: origin.lng, fame: 2 });

describe("the cost of the chosen types", () => {
  it("never spends more than 3 Google searches, with all five picked", async () => {
    searchNearbyTypes.mockResolvedValue([]);
    searchTextPlaces.mockResolvedValue([]);
    fetchLittleKnown.mockResolvedValue([]);
    await runTool("find_theme_places", "{}", chosen([...FOCUS_TYPES]));
    expect(searchNearbyTypes.mock.calls.length + searchTextPlaces.mock.calls.length).toBeLessThanOrEqual(3);
  });
});

describe("hidden gems", () => {
  it("come from Wikidata with no Google search when it has enough", async () => {
    fetchLittleKnown.mockResolvedValue([little("Q1", "עין אחת"), little("Q2", "עין שתיים"), little("Q3", "עין שלוש")]);
    const run = await runTool("find_theme_places", "{}", chosen(["hidden_gems"]));
    expect(searchNearbyTypes).not.toHaveBeenCalled();
    expect(searchTextPlaces).not.toHaveBeenCalled();
    expect(run.state.candidates.map((c) => [c.placeId, c.category, c.focus])).toEqual([
      ["wd:Q1", "nature", ["hidden_gems"]],
      ["wd:Q2", "nature", ["hidden_gems"]],
      ["wd:Q3", "nature", ["hidden_gems"]],
    ]);
    expect(run.state.focusShort).toBeUndefined();
  });

  it("a failing Wikidata falls back to one Google search and never fails the turn", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchLittleKnown.mockRejectedValue(new Error("timeout"));
    searchNearbyTypes.mockResolvedValue([]);
    const run = await runTool("find_theme_places", "{}", chosen(["hidden_gems"]));
    expect(searchNearbyTypes).toHaveBeenCalledTimes(1);
    expect(run.state.focusShort?.missing).toEqual(["hidden_gems"]);
  });

  it("the little-known query keeps only places with 1 to 3 Wikipedia editions", async () => {
    const { sparqlFor } = await vi.importActual<typeof import("@/lib/places/notable")>("@/lib/places/notable");
    const box = { south: 1, west: 2, north: 3, east: 4 };
    expect(sparqlFor(box, true)).toContain("FILTER(?sl >= 1 && ?sl <= 3)");
    expect(sparqlFor(box)).not.toContain("?sl >= 1");
  });
});

describe("set_focus", () => {
  it("sets the chat's types from the model, and refuses mid-walk and unknown ids", async () => {
    const plain: AssistantState = { ...EMPTY_STATE, origin, limitsSettled: true, candidates: [], params: {} };
    const set = async (args: unknown, state = plain) => runTool("set_focus", JSON.stringify(args), state);
    expect((await set({ types: ["nature_parks"], only: true })).state.params.focus).toEqual({ types: ["nature_parks"], strict: true, from: "words" });
    expect((await set({ types: ["casino"], only: true })).state.params.focus).toBeUndefined();
    expect((await set({ types: ["viewpoints"], only: false }, { ...plain, loopHome: origin })).state.params.focus).toBeUndefined();
  });
});
