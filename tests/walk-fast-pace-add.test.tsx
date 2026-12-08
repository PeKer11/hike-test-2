/**
 * Regression: "you're ahead of time, add a stop? yes" must add that exact place.
 * Same harness as `walk-hud.test.tsx`: a real simulated walk, `fetch` the only fake.
 * `/api/nearby` returns one café just off the route ahead; `/api/walk-plan` echoes
 * the stops it is asked to keep, so the assertions read what the planner was told.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

const MUSEUM = attraction("a1", "City Museum", 32.09);
const CATHEDRAL = attraction("a2", "Old Cathedral", 32.11);

const CAFE: Attraction = {
  id: "osm-node-777",
  name: "Café Ahead",
  coordinates: { lat: 32.09, lng: 34.7806 }, // ~60 m east of the route, ahead of the start
  category: "food",
  avgVisitMinutes: 20,
  tags: { name: "Café Ahead" },
};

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
let walkPlanCalls: Body[];
let assistantCalls: number;
let failRebuild: boolean;
let dropAdded: boolean;
let noNearby: boolean;
let settingsStore: Record<string, string>;

function installFetch() {
  walkPlanCalls = [];
  assistantCalls = 0;
  failRebuild = false;
  dropAdded = false;
  noNearby = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/walk-plan")) {
        const body = JSON.parse(String(init?.body)) as Body;
        walkPlanCalls.push(body);
        if (failRebuild && body.explicitAttractions) return { ok: false, json: async () => ({ error: "boom" }) };
        let kept = (body.explicitAttractions as Attraction[] | undefined) ?? [MUSEUM, CATHEDRAL];
        if (dropAdded) kept = kept.filter((a) => a.id !== CAFE.id);
        return { ok: true, json: async () => planOf(kept) };
      }
      if (url === "/api/nearby") {
        return {
          ok: true,
          json: async () => ({
            places: noNearby ? [] : [{ ...CAFE, source: "osm", verification: "registered", kind: "poi" }],
          }),
        };
      }
      if (url === "/api/walk-assistant") assistantCalls += 1;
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

async function startFastWalk(untilQuestion = true) {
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
  fireEvent.click(screen.getByRole("button", { name: "Fast pace" }));
  await flush();
  await advance(45_000);
  // The pace card appears first; the companion's question about a named place a moment later.
  if (untilQuestion) await advance(20_000);
}

function expectCafeAdded() {
  const last = walkPlanCalls.at(-1)!;
  expect((last.explicitAttractions as Attraction[]).map((a) => a.id)).toContain(CAFE.id);
  expect(last.pinnedAttractionIds as string[]).toContain(CAFE.id);
  expect(last.fillRemainingTime).toBe(false);
  expect(screen.getByTestId("walk-notice").textContent).toContain("Added: Café Ahead");
  // The sheet offers Undo for the change.
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
}

beforeEach(() => {
  vi.useFakeTimers();
  settingsStore = { "walk-settings": JSON.stringify({ ...DEFAULT_WALK_SETTINGS, deviationMode: "ask" }) };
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

describe("ahead of pace: yes adds the named place", () => {
  it("the companion's Add it adds Café Ahead, pinned, and the sheet says so", async () => {
    await startFastWalk();
    expect(screen.getByText(/You're ahead of time\. Add Café Ahead/)).toBeTruthy();
    const callsBefore = walkPlanCalls.length;
    fireEvent.click(screen.getByRole("button", { name: "Add it" }));
    await flush();
    expect(walkPlanCalls.length).toBe(callsBefore + 1);
    expectCafeAdded();
  });

  it("the pace card names the place, and its Add button adds it directly, without asking the assistant", async () => {
    await startFastWalk(false);
    fireEvent.click(screen.getByRole("button", { name: /^Add Café Ahead · \+\d+ min$/ }));
    await flush();
    expectCafeAdded();
    expect(assistantCalls).toBe(0);
  });

  it("says so on the sheet when the rebuild fails, and keeps the walk", async () => {
    await startFastWalk();
    failRebuild = true;
    fireEvent.click(screen.getByRole("button", { name: "Add it" }));
    await flush();
    expect(screen.getByTestId("walk-notice").textContent).toContain("Couldn't update your route");
    expect(screen.getByTestId("walk-hud")).toBeTruthy();
  });

  it("Undo takes the add back out: the place is unpinned and the notice goes", async () => {
    await startFastWalk();
    fireEvent.click(screen.getByRole("button", { name: "Add it" }));
    await flush();
    expect(screen.getByTestId("map").getAttribute("data-pinned")).toContain(CAFE.id);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await flush();
    expect(screen.getByTestId("map").getAttribute("data-pinned") ?? "").not.toContain(CAFE.id);
    expect(screen.queryByTestId("walk-notice")).toBeNull();
  });

  it("says nothing fits when the rebuild comes back without the place", async () => {
    await startFastWalk();
    dropAdded = true;
    fireEvent.click(screen.getByRole("button", { name: "Add it" }));
    await flush();
    expect(screen.getByTestId("walk-notice").textContent).toContain("No place fits");
  });

  it("the keyword chat's Add a stop adds the best place ahead, not a generic fill", async () => {
    await startFastWalk(false);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const box = within(screen.getByTestId("walk-chat")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "add a stop" } });
    fireEvent.submit(box.closest("form")!);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Add a stop" }));
    await flush();
    expectCafeAdded();
    expect(assistantCalls).toBe(0);
  });

  it("with nothing to add, Add a stop says nothing fits and never fills the time with a rebuild", async () => {
    noNearby = true; // discovery finds nothing from the first fix
    await startFastWalk(false);
    const callsBefore = walkPlanCalls.length;
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const box = within(screen.getByTestId("walk-chat")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "add a stop" } });
    fireEvent.submit(box.closest("form")!);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Add a stop" }));
    await flush();
    expect(walkPlanCalls.slice(callsBefore).some((b) => b.fillRemainingTime === true)).toBe(false);
    expect(walkPlanCalls.length).toBe(callsBefore);
    expect(screen.getByTestId("walk-notice").textContent).toContain("No place fits");
  });
});
