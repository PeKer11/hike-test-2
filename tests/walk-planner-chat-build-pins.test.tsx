/** Stability B5: a fresh chat build pins the stops the chat promised, so the planner cannot drop one for its own time estimate. */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Attraction, Coordinates, WalkPlan, WalkSegment } from "@/lib/types";

vi.mock("@/components/map", () => ({ DynamicMap: () => <div data-testid="map" /> }));
vi.mock("@/lib/hooks/useIsSignedIn", () => ({ useIsSignedIn: () => true }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

type ChatProps = { onBuild: (build: Record<string, unknown>) => Promise<boolean> };
let chat: ChatProps | null = null;
vi.mock("@/components/assistant/AssistantChat", () => ({
  AssistantChat: (props: ChatProps) => {
    chat = props;
    return null;
  },
}));

const { WalkPlannerApp } = await import("@/components/planner/WalkPlannerApp");

const ORIGIN: Coordinates = { lat: 32.08, lng: 34.78 };
const stop = (id: string, name: string, lat: number): Attraction => ({ id, name, coordinates: { lat, lng: 34.78 }, category: "museum", avgVisitMinutes: 5, tags: {} });
const STOPS = [stop("a1", "City Museum", 32.09), stop("a2", "Old Cathedral", 32.11)];
const segmentTo = (to: Attraction): WalkSegment => ({ from: { name: "origin", coordinates: ORIGIN }, to, distanceMeters: 900, walkingMinutes: 13 });
const PLAN: WalkPlan = { orderedAttractions: STOPS, segments: STOPS.map(segmentTo), totalDistanceMeters: 4000, totalMinutes: 99, feasible: true, droppedAttractions: [], geometry: [ORIGIN, { lat: 32.116, lng: 34.78 }] };

let answer: WalkPlan;
let walkPlanBodies: Array<Record<string, unknown>>;
beforeEach(() => {
  walkPlanBodies = [];
  answer = PLAN;
  chat = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (typeof url === "string" && url.startsWith("/api/walk-plan")) {
        walkPlanBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return { ok: true, json: async () => answer };
      }
      if (url === "/api/nearby") return { ok: true, json: async () => ({ places: [] }) };
      return { ok: false, status: 404, json: async () => ({ error: "not stubbed here" }) };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a fresh chat build", () => {
  it("sends the chat's stops as pinned", async () => {
    render(<WalkPlannerApp />);
    await waitFor(() => expect(chat).not.toBeNull());
    await act(async () => {
      await chat!.onBuild({ origin: ORIGIN, availableMinutes: 90, walkingPaceMinPerKm: 15, radiusMeters: 3000, stops: STOPS });
    });
    const body = walkPlanBodies[walkPlanBodies.length - 1];
    expect(body.pinnedAttractionIds).toEqual(expect.arrayContaining(["a1", "a2"]));
  });

  const build = async () => {
    render(<WalkPlannerApp />);
    await waitFor(() => expect(chat).not.toBeNull());
    await act(async () => {
      await chat!.onBuild({ origin: ORIGIN, availableMinutes: 90, walkingPaceMinPerKm: 15, radiusMeters: 3000, stops: STOPS });
    });
  };
  it("shows no over-budget warning when the planner's own estimate is over but no pinned stop was dropped", async () => {
    answer = { ...PLAN, feasible: false };
    await build();
    expect(screen.queryByText(/pinned stop/)).toBeNull();
  });
  it("still warns when a pinned stop really was dropped", async () => {
    answer = { ...PLAN, feasible: false, orderedAttractions: [STOPS[0]], droppedAttractions: [STOPS[1]] };
    await build();
    expect(await screen.findByText(/pinned stop/)).toBeTruthy();
  });
});
