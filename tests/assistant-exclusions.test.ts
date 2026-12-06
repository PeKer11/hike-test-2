/**
 * P6 (docs/MEMORY-RECSYS-REDESIGN-PLAN-2026-11-29.md): the planner chat keeps what the walker said no to and what the
 * walk in progress asks for, the same way the walk chat does.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: vi.fn(async () => { throw new Error("no network in tests"); }) }));
const searchNearbyPlaces = vi.fn();
vi.mock("@/lib/api/google-places-client", () => ({ searchTextPlaces: vi.fn(), searchNearbyPlaces: (...a: unknown[]) => searchNearbyPlaces(...a) }));

import { currentWalkNote, parseCurrentWalk, seedCurrentWalk, seedWalkingParams } from "@/lib/assistant/current-walk";
import { EMPTY_STATE, type AssistantState, type Candidate } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { runTool } from "@/lib/assistant/tools";

afterEach(() => vi.clearAllMocks());

const origin = { lat: 32.07, lng: 34.77 };
const cand = (id: string, category: Candidate["category"], placeId = `g-${id}`): Candidate => ({ id, name: id, coordinates: { lat: 32.071, lng: 34.771 }, category, placeId });

describe("set_walk_params exclusions", () => {
  it("records excluded kinds and places, adds to them, and clear [exclusions] drops them", async () => {
    const state: AssistantState = { ...EMPTY_STATE, candidates: [cand("c1", "museum")] };
    const one = await runTool("set_walk_params", JSON.stringify({ exclude_categories: ["park"], exclude_places: ["c1"] }), state);
    expect(one.state.exclude).toEqual({ categories: ["park"], placeIds: ["g-c1"] });
    const two = await runTool("set_walk_params", JSON.stringify({ exclude_categories: ["food", "park"] }), one.state);
    expect(two.state.exclude?.categories).toEqual(["park", "food"]);
    const cleared = await runTool("set_walk_params", JSON.stringify({ clear: ["exclusions"] }), two.state);
    expect(cleared.state.exclude).toBeUndefined();
  });

  it("is stored (asState keeps known kinds only)", () => {
    const s = asState({ exclude: { categories: ["park", "jetpacks", "park"], placeIds: ["g1", 5] } });
    expect(s.exclude).toEqual({ categories: ["park"], placeIds: ["g1"] });
    expect(asState({ exclude: { categories: ["x"] } }).exclude).toBeUndefined();
  });
});

describe("find_nearby", () => {
  it("refuses an excluded kind without searching", async () => {
    const state: AssistantState = { ...EMPTY_STATE, origin, exclude: { categories: ["park"], placeIds: [] } };
    const run = await runTool("find_nearby", JSON.stringify({ category: "park" }), state);
    expect(run.output).toMatch(/said no to park/);
    expect(searchNearbyPlaces).not.toHaveBeenCalled();
  });

  it("leaves out a place the walker said no to", async () => {
    searchNearbyPlaces.mockResolvedValue([
      { placeId: "g-no", name: "Rejected Cafe", coordinates: { lat: 32.071, lng: 34.77 }, primaryType: "cafe", types: ["cafe"] },
      { placeId: "g-ok", name: "Fine Cafe", coordinates: { lat: 32.072, lng: 34.77 }, primaryType: "cafe", types: ["cafe"] },
    ]);
    const state: AssistantState = { ...EMPTY_STATE, origin, exclude: { categories: [], placeIds: ["g-no"] } };
    const run = await runTool("find_nearby", JSON.stringify({ category: "food" }), state);
    expect(run.output).toMatch(/Fine Cafe/);
    expect(run.output).not.toMatch(/Rejected Cafe/);
  });
});

describe("build_walk", () => {
  const settled = (over: Partial<AssistantState> = {}): AssistantState => ({ ...EMPTY_STATE, origin, limitsSettled: true, candidates: [cand("c1", "park"), cand("c2", "food")], exclude: { categories: ["park"], placeIds: [] }, ...over });

  it("refuses a stop of an excluded kind", async () => {
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), settled());
    expect(run.output).toMatch(/said no to c1 \(park\)/);
    expect(run.action).toBeUndefined();
  });

  it("drops the protection of a current stop when the walker says no this turn (P0-2)", async () => {
    const state = settled({ exclude: undefined, current: { ids: ["c1"], source: "walking" } });
    const said = await runTool("set_walk_params", JSON.stringify({ exclude_categories: ["park"] }), state);
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), said.state);
    expect(run.output).toMatch(/said no to c1 \(park\)/);
    expect(run.action).toBeUndefined();
  });

  it("keeps a stop already on the walk (it is the walker's to drop), and tells the client the exclusions", async () => {
    const state = settled({ current: { ids: ["c1"], source: "walking" } });
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), state);
    expect(run.action).toMatchObject({ type: "build", excludedCategories: ["park"] });
  });
});

describe("the walk in progress tells the chat what the walker asked for", () => {
  const walk = (constraints: unknown, source = "walking") => ({
    source,
    start: origin,
    totalMin: 95,
    remainingMin: 64,
    pace: { plannedMinPerKm: 15 },
    stops: [{ name: "A", coordinates: { lat: 32.071, lng: 34.771 }, category: "museum" }],
    constraints,
  });

  it("clamps the constraints, and ignores them on a walk that is not under way", () => {
    expect(parseCurrentWalk(walk({ budgetLeftMin: 27.6, loop: true, excludedCategories: ["park", "lasers"] }))!.constraints).toEqual({ budgetLeftMin: 28, loop: true, excludedCategories: ["park"] });
    expect(parseCurrentWalk(walk({ budgetLeftMin: 30 }, "plan"))!.constraints).toBeUndefined();
  });

  it("a stated time is not overwritten by the walk's own clock, and a loop stays a loop", () => {
    const parsed = parseCurrentWalk(walk({ budgetLeftMin: 28, loop: true, excludedCategories: [] }))!;
    const state = seedWalkingParams(seedCurrentWalk({ ...EMPTY_STATE, params: { timeMinutes: 180 } }, parsed), parsed);
    expect(state.params.timeMinutes).toBe(28);
    expect(state.params.endDistanceKm).toBe(0);
    // Without a stated time the walk's own time left is used, as before.
    const plain = parseCurrentWalk(walk(undefined))!;
    expect(seedWalkingParams(EMPTY_STATE, plain).params.timeMinutes).toBe(64);
  });

  it("the walk's excluded kinds become the chat's, and the note says what was asked", () => {
    const parsed = parseCurrentWalk(walk({ budgetLeftMin: 28, excludedCategories: ["park"] }))!;
    const state = seedCurrentWalk({ ...EMPTY_STATE, exclude: { categories: ["food"], placeIds: ["g1"] } }, parsed);
    expect(state.exclude).toEqual({ categories: ["food", "park"], placeIds: ["g1"] });
    expect(currentWalkNote(state)).toMatch(/hard time limit, about 28 min left; no park places/);
  });
});
