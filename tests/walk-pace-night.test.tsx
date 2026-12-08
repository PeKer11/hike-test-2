/**
 * Getting dark, and a fast walker with a choice: the sunset question names the daylight stop it would drop, its
 * "Continue, avoid alleys" answer rebuilds the rest and runs the back-alley check with the night forced, and the
 * fast-pace card shows close places as options. Same harness as `walk-fast-pace-add.test.tsx`: a real simulated walk,
 * `fetch` the only fake, and a list of every URL asked so that no paid endpoint can slip in.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ASSISTANT_DEFAULTS_STORAGE_KEY } from "@/lib/assistant/defaults";
import type { Attraction, Coordinates, WalkPlan } from "@/lib/types";
import { DEFAULT_WALK_SETTINGS } from "@/lib/types/walk-settings";

/** A walk starts at peek (deck, numbers, credits); Ask and End walk wait in half. Tests that use them raise the sheet first. */
function raiseSheet() {
  if (screen.getByTestId("walk-hud").getAttribute("data-sheet") === "peek") fireEvent.click(screen.getByRole("button", { name: /^(Expand or collapse|הרחבה או כיווץ)$/ }));
}

// Same stand-in, and the same reason, as `tests/walk-planner-app.test.tsx`.
vi.mock("@/components/map", () => ({
  DynamicMap: ({
    waypoints,
    pinnedIds = [],
    onTogglePin,
  }: {
    waypoints: { id: string; name: string }[];
    pinnedIds?: string[];
    onTogglePin?: (id: string) => void;
  }) => (
    <div data-testid="map" data-pinned={pinnedIds.join(",")}>
      {waypoints.map((waypoint) => (
        <button
          key={waypoint.id}
          type="button"
          aria-label={`Map marker ${waypoint.name}`}
          onClick={() => onTogglePin?.(waypoint.id)}
        />
      ))}
    </div>
  ),
}));

const { WalkPlannerApp } = await import("@/components/planner/WalkPlannerApp");

const ORIGIN: Coordinates = { lat: 32.08, lng: 34.78 };

/**
 * A straight line due north, and a long one. Straight because a route that
 * doubles back can measure a stray against the wrong segment — the same reason
 * the sibling suite uses one. Long because the walk has to survive the ninety
 * seconds the off-route question stands, and at 10× playback that is around
 * ten kilometres of walking; a route the simulator finishes stops the tracker
 * and takes the situation under test off the table.
 *
 * That was a 30 km line. "Ahead of time" is now judged against the time the walker set, and 30 km cannot be
 * walked in 90 minutes at any pace, so the line is 3 km: long enough for the fast walker's first minutes.
 */
const ROUTE: Coordinates[] = [ORIGIN, { lat: 32.107, lng: 34.78 }];

function attraction(id: string, name: string, lat: number): Attraction {
  return {
    id,
    name,
    coordinates: { lat, lng: 34.78 },
    category: "museum",
    avgVisitMinutes: 20,
    tags: {},
  };
}

const FOOD: Attraction = { id: "a1", name: "Dinner Place", coordinates: { lat: 32.09, lng: 34.78 }, category: "food", avgVisitMinutes: 20, tags: {} };
const PARK: Attraction = { id: "a2", name: "Hill Park", coordinates: { lat: 32.104, lng: 34.78 }, category: "park", avgVisitMinutes: 20, tags: {} };
const CAFE: Attraction = { id: "osm-node-777", name: "Cafe Ahead", coordinates: { lat: 32.09, lng: 34.7806 }, category: "food", avgVisitMinutes: 20, tags: { name: "Cafe Ahead" } };
const BISTRO: Attraction = { id: "osm-node-778", name: "Bistro Ahead", coordinates: { lat: 32.0905, lng: 34.7806 }, category: "food", avgVisitMinutes: 20, tags: { name: "Bistro Ahead" } };

function planOf(attractions: Attraction[]): WalkPlan {
  return {
    orderedAttractions: attractions,
    segments: attractions.map((to) => ({ from: { name: "origin", coordinates: ORIGIN }, to, distanceMeters: 900, walkingMinutes: 13 })),
    totalDistanceMeters: 900 * attractions.length,
    totalMinutes: 33 * attractions.length,
    feasible: true,
    droppedAttractions: [],
    geometry: ROUTE,
  };
}

type Body = Record<string, unknown>;
let urls: string[];
let walkPlanCalls: Body[];
let comfortCalls: Body[];
/** What the alley check answers: a better way, none, or a failure. */
let comfortAnswer: "better" | "none" | "fail";
let nearby: Attraction[];
let settingsStore: Record<string, string>;
const LIT_LINE: Coordinates[] = [ORIGIN, { lat: 32.0905, lng: 34.7803 }, { lat: 32.107, lng: 34.78 }];

function installFetch() {
  urls = [];
  walkPlanCalls = [];
  comfortCalls = [];
  comfortAnswer = "better";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      urls.push(url);
      if (url.startsWith("/api/walk-plan")) {
        const body = JSON.parse(String(init?.body)) as Body;
        walkPlanCalls.push(body);
        return { ok: true, json: async () => planOf((body.explicitAttractions as Attraction[] | undefined) ?? [FOOD, PARK]) };
      }
      if (url === "/api/route-comfort") {
        comfortCalls.push(JSON.parse(String(init?.body)) as Body);
        if (comfortAnswer === "fail") return { ok: false, status: 502, json: async () => ({}) };
        if (comfortAnswer === "none") return { ok: true, json: async () => ({ routeM: 3000, backWayM: 400, share: 0.13, runs: 2, strictM: 0 }) };
        return {
          ok: true,
          json: async () => ({
            routeM: 3000, backWayM: 400, share: 0.13, runs: 2, strictM: 0,
            candidate: { geometry: LIT_LINE, distanceM: 3030, backWayM: 0, runs: 0, strictM: 0 },
          }),
        };
      }
      if (url === "/api/nearby") {
        return { ok: true, json: async () => ({ places: nearby.map((p) => ({ ...p, source: "osm", verification: "registered", kind: "poi" })) }) };
      }
      return { ok: false, status: 404, json: async () => ({ error: "not stubbed here" }) };
    }),
  );
}

async function flush() {
  await act(async () => {});
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
}

async function startWalk() {
  render(<WalkPlannerApp />);
  await flush();
  fireEvent.change(screen.getByPlaceholderText("Latitude"), { target: { value: String(ORIGIN.lat) } });
  fireEvent.change(screen.getByPlaceholderText("Longitude"), { target: { value: String(ORIGIN.lng) } });
  fireEvent.click(screen.getByRole("button", { name: "Build walking route" }));
  await flush();
  fireEvent.click(screen.getByLabelText(/Simulate this walk|הדמיית הליכה/));
  fireEvent.click(screen.getByRole("button", { name: "Start Walk" }));
  await flush();
  raiseSheet();
  await advance(3_000);
}

// Tel Aviv, 21 June 2026: sunset is about 19:50 local. Start 35 minutes before it.
const SUNSET_TLV = Date.UTC(2026, 5, 21, 16, 50);

beforeEach(() => {
  vi.useFakeTimers();
  settingsStore = { "walk-settings": JSON.stringify({ ...DEFAULT_WALK_SETTINGS, deviationMode: "ask" }) };
  nearby = [];
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => settingsStore[key] ?? null,
      setItem: (key: string, value: string) => {
        settingsStore[key] = value;
      },
      removeItem: (key: string) => {
        delete settingsStore[key];
      },
      clear: () => {
        settingsStore = {};
      },
    },
  });
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function expectNoPaidEndpoint() {
  for (const u of urls) {
    expect(u).not.toMatch(/ai-walk-plan|\/api\/assistant|walk-assistant|google|places/i);
  }
}

describe("getting dark", () => {
  beforeEach(() => {
    vi.setSystemTime(SUNSET_TLV - 35 * 60_000);
  });

  it("names the daylight stop it would drop and keeps the dinner", async () => {
    await startWalk();
    // The first tick of the companion (every 15 s) puts the question up; the next one takes it down.
    await advance(13_000);
    expect(screen.getByText(/Skip Hill Park\? It will be dark when we get there\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Shorten" }));
    await flush();
    const last = walkPlanCalls.at(-1)!;
    expect((last.explicitAttractions as Attraction[]).map((a) => a.id)).toEqual(["a1"]);
    expectNoPaidEndpoint();
  });

  it("Continue, avoid alleys: the rest without the park, then the alley check forced to night, with a way back", async () => {
    await startWalk();
    // The first tick of the companion (every 15 s) puts the question up; the next one takes it down.
    await advance(13_000);
    const before = walkPlanCalls.length;
    const comfortBefore = comfortCalls.length;
    fireEvent.click(screen.getByRole("button", { name: "Continue, avoid alleys" }));
    await flush();
    await flush();
    expect(walkPlanCalls.length).toBe(before + 1);
    expect((walkPlanCalls.at(-1)!.explicitAttractions as Attraction[]).map((a) => a.id)).toEqual(["a1"]);
    expect(comfortCalls.length).toBe(comfortBefore + 1);
    expect(comfortCalls.at(-1)!.night).toBe(true);
    expect(screen.getByText(/Moved to a way with fewer alleys/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to the previous way" }));
    await flush();
    expect(screen.queryByText(/Moved to a way with fewer alleys/)).toBeNull();
    // Only the free router, the free check and the places already loaded: nothing paid was asked.
    expect(urls.filter((u) => !/^\/api\/(walk-plan|route-comfort|nearby|conditions|trail-intelligence)/.test(u))).toEqual([]);
    expectNoPaidEndpoint();
  });

  async function tapAvoidAlleys() {
    await startWalk();
    await advance(13_000);
    fireEvent.click(screen.getByRole("button", { name: "Continue, avoid alleys" }));
    await flush();
    await flush();
  }

  it("says so when there is no way with fewer alleys", async () => {
    comfortAnswer = "none";
    await tapAvoidAlleys();
    expect(screen.getByText("Found no way with fewer alleys. Staying on this one.")).toBeTruthy();
    expect(screen.queryByText(/Moved to a way/)).toBeNull();
  });

  it("says so when the streets could not be checked", async () => {
    comfortAnswer = "fail";
    await tapAvoidAlleys();
    expect(screen.getByText("Couldn't check the streets ahead for alleys. Staying on this route.")).toBeTruthy();
  });

  it("a walker whose setting is the shortest way still gets the detour they asked for here", async () => {
    settingsStore[ASSISTANT_DEFAULTS_STORAGE_KEY] = JSON.stringify({ streetLevel: "shortest" });
    await tapAvoidAlleys();
    expect(comfortCalls.at(-1)!.level).toBe("balanced");
    expect(screen.getByText(/Moved to a way with fewer alleys/)).toBeTruthy();
  });
});

describe("a fast walker with a choice", () => {
  async function fastWalk() {
    await startWalk();
    fireEvent.click(screen.getByRole("button", { name: "Fast pace" }));
    await flush();
    await advance(45_000);
  }

  it("two close places are two named buttons on the card, the first is primary, and a tap adds that place", async () => {
    nearby = [CAFE, BISTRO];
    await fastWalk();
    // Bistro Ahead is a little nearer the route, so it ranks first.
    const first = screen.getByRole("button", { name: /^Bistro Ahead · food · \+\d+ min$/ });
    const second = screen.getByRole("button", { name: /^Cafe Ahead · food · \+\d+ min$/ });
    expect(first.className).toContain("bg-terra");
    expect(first.className).toContain("basis-full");
    expect(second.className).not.toContain("bg-terra");
    expect(screen.getByRole("button", { name: "Extend the hike" })).toBeTruthy();
    const before = walkPlanCalls.length;
    fireEvent.click(second);
    await flush();
    expect(walkPlanCalls.length).toBe(before + 1);
    expect((walkPlanCalls.at(-1)!.explicitAttractions as Attraction[]).map((a) => a.id)).toContain(CAFE.id);
    expectNoPaidEndpoint();
  });

  it("after the companion's question replaces the card, the options are still there (2 shown, the rest behind More)", async () => {
    nearby = [CAFE, BISTRO];
    await fastWalk();
    await advance(20_000);
    expect(screen.getByText("You're ahead of time. Add a stop?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Cafe Ahead · food/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Bistro Ahead · food/ })).toBeTruthy();
  });
});
