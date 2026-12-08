/**
 * `WalkPlannerApp` as the walker drives it.
 *
 * Everything else in `tests/` covers one module's own logic. This file covers
 * the thing that has none of its own and decides everything anyway: which
 * rebuild path clears which state, what is wired up at which walk phase, and
 * whether a pin set on one surface is the same pin the next request carries.
 * Those are one-line decisions inside a 500-line component, they have been
 * checked by clicking around a browser and by nothing else, and they are
 * exactly the kind of line that gets edited by someone working next door.
 *
 * Nothing under test is stood in for. The real component mounts with its real
 * hooks, the real `WalkCompanionPanel` form, the real `AttractionDistancesPanel`,
 * the real `VisitTracker` and the real request builders. `fetch` is the only
 * fake, at the network boundary, the same way `tests/heading-continued-rebuild.ts`
 * fakes it — plus the map, for the reason given on the mock itself.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Attraction, Coordinates, WalkPlan, WalkSegment } from "@/lib/types";

/**
 * Leaflet is the one thing here that cannot run: `MapView` needs a live map
 * with a viewport, which jsdom has no answer for — the same wall
 * `tests/map-markers.test.tsx` hits, and its stand-in is the precedent for
 * this one. What the planner actually decides about the map is which props it
 * hands it, so the stand-in renders exactly those: whether a tap is wired at
 * all, which stops are drawn pinned, and a button per marker that fires the
 * tap. `MapMarkers`' own rendering of all that is that file's subject, not
 * this one's.
 */
vi.mock("@/components/map", () => ({
  DynamicMap: ({
    waypoints,
    pinnedIds = [],
    onTogglePin,
    onRemoveStop,
    onAddPlace,
    routeGeometry,
    followPosition,
    previewPlaces = [],
  }: {
    previewPlaces?: unknown[];
    waypoints: { id: string; name: string }[];
    pinnedIds?: string[];
    onTogglePin?: (id: string) => void;
    onRemoveStop?: (id: string) => void;
    onAddPlace?: (place: Attraction) => void;
    routeGeometry: Coordinates[];
    followPosition?: boolean;
  }) => (
    <div
      data-testid="map"
      data-pin-tap={onTogglePin ? "wired" : "unwired"}
      data-remove-tap={onRemoveStop ? "wired" : "unwired"}
      data-pinned={pinnedIds.join(",")}
      data-route-points={String(routeGeometry.length)}
      data-following={followPosition ? "yes" : "no"}
      data-place-pins={String(previewPlaces.length)}
    >
      {waypoints.map((waypoint) => (
        <span key={waypoint.id}>
          <button type="button" aria-label={`Map marker ${waypoint.name}`} onClick={() => onTogglePin?.(waypoint.id)} />
          {onRemoveStop ? <button type="button" aria-label={`Remove ${waypoint.name}`} onClick={() => onRemoveStop(waypoint.id)} /> : null}
        </span>
      ))}
      {/* "Add to walk" on a place popup: a place about 95 m off the test route, 1 km along it. */}
      <button
        type="button"
        aria-label="Add Fountain"
        onClick={() => onAddPlace?.({ id: "p9", name: "Fountain", coordinates: { lat: 32.09, lng: 34.781 }, category: "other", avgVisitMinutes: 10, tags: {} } as Attraction)}
      />
    </div>
  ),
}));

// Signed out unless a test says otherwise (the planner chat only exists for a signed-in walker).
let signedIn = false;
vi.mock("@/lib/hooks/useIsSignedIn", () => ({ useIsSignedIn: () => signedIn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
/** The planner chat's props, as the planner last handed them. */
type ChatProps = { getCurrentWalk: () => unknown; resetTick?: number; onPlacesChange: (places: Attraction[]) => void; onBuild: (build: Record<string, unknown>) => unknown };
let chat: ChatProps | null = null;
vi.mock("@/components/assistant/AssistantChat", () => ({
  AssistantChat: (props: ChatProps) => {
    chat = props;
    return null;
  },
}));

const { WalkPlannerApp } = await import(
  "@/components/planner/WalkPlannerApp"
);

const ORIGIN: Coordinates = { lat: 32.08, lng: 34.78 };

// Long enough that the simulator never walks off the end of it inside a test,
// and straight, so a stray is always measured against the one segment.
const ROUTE: Coordinates[] = [ORIGIN, { lat: 32.35, lng: 34.78 }];

function attraction(id: string, name: string): Attraction {
  return {
    id,
    name,
    coordinates: { lat: 32.081, lng: 34.781 },
    category: "museum",
    avgVisitMinutes: 20,
    tags: {},
  };
}

const MUSEUM = attraction("a1", "City Museum");
const CATHEDRAL = attraction("a2", "Old Cathedral");
const MARKET = attraction("a3", "Covered Market");

function segmentTo(to: Attraction): WalkSegment {
  return {
    from: { name: "origin", coordinates: ORIGIN },
    to,
    distanceMeters: 600,
    walkingMinutes: 9,
  };
}

function planOf(
  attractions: Attraction[],
  overrides: Partial<WalkPlan> = {},
): WalkPlan {
  return {
    orderedAttractions: attractions,
    segments: attractions.map(segmentTo),
    totalDistanceMeters: 600 * attractions.length,
    totalMinutes: 29 * attractions.length,
    feasible: true,
    droppedAttractions: [],
    geometry: ROUTE,
    ...overrides,
  };
}

type WalkPlanBody = Record<string, unknown>;
type StubResponse = { ok: boolean; json: () => Promise<unknown> };

/** Every body POSTed to `/api/walk-plan`, in order. */
let walkPlanCalls: WalkPlanBody[];
/** Queued answers to those posts; the last one repeats once the queue empties. */
let walkPlanQueue: ((signal?: AbortSignal | null) => Promise<StubResponse>)[];

function respondWith(plan: WalkPlan) {
  return async () => ({ ok: true, json: async () => plan });
}

function installFetch() {
  walkPlanCalls = [];
  walkPlanQueue = [];

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (typeof url === "string" && url.startsWith("/api/walk-plan")) {
        walkPlanCalls.push(
          init?.body ? (JSON.parse(String(init.body)) as WalkPlanBody) : {},
        );
        const responder = walkPlanQueue.shift() ?? respondWith(planOf([MUSEUM]));
        return responder(init?.signal);
      }

      // Everything else the mounted tree reaches for on its own — prompt
      // history, standing facts, the trail briefing. None of it is this file's
      // subject, and each already handles a failed call by leaving its panel
      // alone, so refusing is both the smallest answer and the one that makes
      // an accidental new dependency visible rather than silently satisfied.
      return { ok: false, json: async () => ({ error: "not stubbed here" }) };
    }),
  );
}

function renderPlanner() {
  return render(<WalkPlannerApp />);
}

function fillOrigin(origin: Coordinates = ORIGIN) {
  fireEvent.change(screen.getByPlaceholderText("Latitude"), {
    target: { value: String(origin.lat) },
  });
  fireEvent.change(screen.getByPlaceholderText("Longitude"), {
    target: { value: String(origin.lng) },
  });
}

function clickBuild() {
  fireEvent.click(screen.getByRole("button", { name: "Build walking route" }));
}

/** Fill the form, build, and wait for the plan to land on screen. */
async function buildWalk(plan: WalkPlan = planOf([MUSEUM, CATHEDRAL])) {
  walkPlanQueue.push(respondWith(plan));
  fillOrigin();
  clickBuild();
  await screen.findByRole("button", { name: "Start Walk" });
}

function mapEl() {
  return screen.getByTestId("map");
}

function pinnedOnMap(): string[] {
  const value = mapEl().getAttribute("data-pinned") ?? "";
  return value === "" ? [] : value.split(",");
}

function tapMapMarker(label: string) {
  fireEvent.click(screen.getByLabelText(`Map marker ${label}`));
}

// `useWalkSettings` reads and writes localStorage directly, and the test
// environment's own implementation is not dependable here — same fresh
// in-memory store per test as `tests/walk-settings.test.tsx` installs.
let settingsStore: Record<string, string> = {};

beforeEach(() => {
  signedIn = false;
  chat = null;
  settingsStore = {};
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


async function startWalk() {
  fireEvent.click(screen.getByLabelText(/Simulate this walk|הדמיית הליכה/));
  fireEvent.click(screen.getByRole("button", { name: "Start Walk" }));
  await screen.findByRole("button", { name: "End Walk" });
}

const removeStop = (name: string) => fireEvent.click(screen.getByLabelText(`Remove ${name}`));
const waypointNames = () => screen.queryAllByLabelText(/^Map marker /).map((b) => b.getAttribute("aria-label"));

describe("removing a stop from the map popup, before the walk starts", () => {
  it("offers the removal only once there is a plan", async () => {
    renderPlanner();
    expect(mapEl().getAttribute("data-remove-tap")).toBe("unwired");
    await buildWalk();
    expect(mapEl().getAttribute("data-remove-tap")).toBe("wired");
  });

  it("rebuilds without that stop, keeping the others in order, and says so with Undo", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL, MARKET]));
    walkPlanQueue.push(respondWith(planOf([MUSEUM, MARKET])));

    removeStop("2. Old Cathedral");

    await screen.findByText("Removed: Old Cathedral");
    const body = walkPlanCalls.at(-1) as { explicitAttractions: { id: string }[]; fixedOrder?: boolean };
    expect(body.explicitAttractions.map((a) => a.id)).toEqual(["a1", "a3"]);
    expect(body.fixedOrder).toBe(true);
    expect(waypointNames()).toEqual(["Map marker 1. City Museum", "Map marker 2. Covered Market"]);
  });

  it("Undo puts the removed stop back", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL]));
    walkPlanQueue.push(respondWith(planOf([MUSEUM])));
    removeStop("2. Old Cathedral");
    await screen.findByText("Removed: Old Cathedral");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => expect(waypointNames()).toHaveLength(2));
    expect(screen.queryByText("Removed: Old Cathedral")).toBeNull();
  });

  it("removing a stop the tap just pinned unpins it and removes it", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL]));
    tapMapMarker("2. Old Cathedral");
    expect(pinnedOnMap()).toEqual(["a2"]);
    walkPlanQueue.push(respondWith(planOf([MUSEUM])));

    removeStop("2. Old Cathedral");

    await screen.findByText("Removed: Old Cathedral");
    expect(pinnedOnMap()).toEqual([]);
  });

  it("a failed rebuild leaves the walk as it was and says so", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL]));
    walkPlanQueue.push(async () => ({ ok: false, json: async () => ({ error: "boom" }) }));

    removeStop("2. Old Cathedral");

    await screen.findByText("Couldn't remove that stop. The walk stays as it was.");
    expect(waypointNames()).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Start Walk" })).toBeTruthy();
  });

  it("the last stop becomes a short walk with no stops (never longer than the walk it replaces)", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM]));
    const calls: unknown[] = [];
    const base = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/walk-options") {
        calls.push(JSON.parse(String(init?.body)));
        return { ok: true, json: async () => ({ options: [{ theme: "nature", geometry: ROUTE, distanceM: 1200, minutes: 15, overlapWalked: 0 }] }) };
      }
      return base(url, init);
    }));

    removeStop("1. City Museum");

    await screen.findByText("Removed: City Museum. A short walk with no stops instead.");
    const sent = (calls[0] as { options: { mode: string; roundTripLengthM: number }[] }).options[0];
    expect(sent.mode).toBe("roundtrip");
    expect(waypointNames()).toHaveLength(0);
    expect(walkPlanCalls).toHaveLength(1); // no new stop search
  });
});

async function tickTracker(ms = 3_000) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("removing a stop while walking", () => {
  it("drops it through the chat's own rebuild, with the notice and Undo", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL]));
    await startWalk();
    await tickTracker();
    walkPlanQueue.push(respondWith(planOf([CATHEDRAL])));

    removeStop("1. City Museum");

    await screen.findByText("Removed: City Museum");
    const body = walkPlanCalls.at(-1) as { explicitAttractions: { id: string }[] };
    expect(body.explicitAttractions.map((a) => a.id)).toEqual(["a2"]);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("the last stop takes the way back with no stops, not a new stop search", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM]));
    await startWalk();
    await tickTracker();
    const calls: unknown[] = [];
    const base = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/walk-options") {
        calls.push(JSON.parse(String(init?.body)));
        return { ok: true, json: async () => ({ options: [{ theme: "back", geometry: ROUTE, distanceM: 400, minutes: 6, overlapWalked: 0 }] }) };
      }
      return base(url, init);
    }));
    const planCallsBefore = walkPlanCalls.length;

    removeStop("1. City Museum");

    await screen.findByText("Removed: City Museum. A short walk with no stops instead.");
    expect((calls[0] as { options: { theme: string }[] }).options[0].theme).toBe("back");
    expect(walkPlanCalls).toHaveLength(planCallsBefore);
  });
});

describe("the versions bar, before the walk starts", () => {
  it("keeps the first walk after a rebuild, and a tap goes back to it without building", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL, MARKET]));
    walkPlanQueue.push(respondWith(planOf([MUSEUM, MARKET])));
    removeStop("2. Old Cathedral");
    await screen.findByText("Removed: Old Cathedral");

    const bar = await screen.findByTestId("plan-versions");
    const chips = within(bar).getAllByRole("button");
    expect(chips.map((c) => c.textContent)).toEqual(["3 stops · 87 min", "2 stops · 58 min"]);
    expect(chips[1].getAttribute("aria-pressed")).toBe("true");

    const calls = walkPlanCalls.length;
    fireEvent.click(chips[0]);
    await waitFor(() => expect(waypointNames()).toHaveLength(3));
    expect(walkPlanCalls.length).toBe(calls);
    expect(within(screen.getByTestId("plan-versions")).getAllByRole("button")[0].getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Add to walk on a map place, before the walk starts", () => {
  /** `/api/walk-options` answers with anchor -> place -> anchor; the rest of the tree keeps the file's own stub. */
  function routeViaPlace(ok = true) {
    const base = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<unknown>;
    const viaCalls: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (typeof url === "string" && url.startsWith("/api/walk-options")) {
        const body = JSON.parse(String(init?.body)) as { origin: Coordinates; endAnchor: Coordinates; options: { stops: Coordinates[] }[] };
        viaCalls.push(body);
        if (!ok) return { ok: false, json: async () => ({}) };
        return { ok: true, json: async () => ({ options: [{ geometry: [body.origin, body.options[0].stops[0], body.endAnchor], distanceM: 500 }] }) };
      }
      return base(url, init);
    }));
    return viaCalls;
  }

  it("keeps the line: the place joins the stops with no rebuild, says so, and becomes a version", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL]));
    const via = routeViaPlace();
    const calls = walkPlanCalls.length;

    fireEvent.click(screen.getByLabelText("Add Fountain"));

    await screen.findByText(/^Added: Fountain/);
    expect(via.length).toBeGreaterThan(0);
    expect(walkPlanCalls.length).toBe(calls);
    expect(waypointNames()).toEqual(["Map marker 1. City Museum", "Map marker 2. Old Cathedral", "Map marker 3. Fountain"]);
    const chips = within(screen.getByTestId("plan-versions")).getAllByRole("button");
    expect(chips).toHaveLength(2);
    expect(chips[1].textContent).toMatch(/^3 stops/);
  });

  it("rebuilds the walk with the place, as before, when the router has no route", async () => {
    renderPlanner();
    await buildWalk(planOf([MUSEUM, CATHEDRAL]));
    routeViaPlace(false);
    walkPlanQueue.push(respondWith(planOf([MUSEUM, CATHEDRAL, MARKET])));
    const calls = walkPlanCalls.length;

    fireEvent.click(screen.getByLabelText("Add Fountain"));

    await waitFor(() => expect(walkPlanCalls.length).toBe(calls + 1));
    const body = walkPlanCalls.at(-1) as { explicitAttractions?: { id: string }[] };
    expect(body.explicitAttractions?.map((a) => a.id)).toContain("p9");
    expect(screen.queryByText(/^Added: Fountain/)).toBeNull();
  });
});
