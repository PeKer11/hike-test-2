// Cost guard for the Plan screen that opens with its map: an idle Plan must not start a paid Google search by itself.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_WALK_SETTINGS } from "@/lib/types/walk-settings";

const searchNearby = vi.fn(async () => ({ places: [] }));
const library = { Place: { searchNearby }, SearchNearbyRankPreference: { POPULARITY: 1 } };
const fakeMap = {
  getCenter: () => ({ lat: () => 32.1, lng: () => 34.8 }),
  getZoom: () => 15,
  getBounds: () => undefined,
  addListener: () => ({ remove: () => {} }),
};
vi.mock("@vis.gl/react-google-maps", () => ({ APIProvider: ({ children }: { children: unknown }) => children, Map: () => null, AdvancedMarker: () => null, InfoWindow: () => null, useMap: () => fakeMap, useMapsLibrary: () => library }));
vi.mock("@/lib/social/flag", () => ({ socialEnabled: () => false, notableEnabled: () => false }));
vi.mock("@/lib/hooks/useIsSignedIn", () => ({ useIsSignedIn: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/components/assistant/AssistantChat", () => ({ AssistantChat: () => null }));

const { GoogleRecommendedLayer, resetRatedMemory } = await import("@/components/map/GoogleRecommendedLayer");
// The map stand-in runs the real rated layer with exactly what the planner hands the map.
const Map = ({ topRated, googleAll, topRatedTap }: { topRated?: boolean; googleAll?: boolean; topRatedTap?: number }) => (
  <div data-testid="map">
    <GoogleRecommendedLayer enabled={Boolean(topRated)} showAll={googleAll} tapTick={topRatedTap} cameraPlaced />
  </div>
);
vi.mock("@/components/map", () => ({ DynamicMap: (p: object) => Map(p) }));
vi.mock("@/components/map/DynamicMap", () => ({ DynamicMap: (p: object) => Map(p), usesGoogleMap: true }));

const { WalkPlannerApp } = await import("@/components/planner/WalkPlannerApp");

let store: Record<string, string>;
beforeEach(() => {
  store = { "walk-settings": JSON.stringify({ ...DEFAULT_WALK_SETTINGS, uiLanguage: "en" }) };
  const mem = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k], clear: () => void (store = {}) };
  vi.stubGlobal("localStorage", mem);
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ places: [] }))));
  searchNearby.mockClear();
  resetRatedMemory();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

describe("an idle Plan with its map up", () => {
  it("shows the map, starts no Google search by itself, and a tap on the pill searches", async () => {
    render(<WalkPlannerApp />);
    await act(async () => {});
    // The map is on screen from the first moment: nothing hides it.
    const map = screen.getByTestId("map");
    for (let n: HTMLElement | null = map; n; n = n.parentElement) expect(n.classList.contains("hidden")).toBe(false);
    // Past the layer's settle time (1.5 s) with the layer on by default: still nothing searched, pill not pressed.
    await wait(2200);
    expect(searchNearby).not.toHaveBeenCalled();
    const pill = screen.getByRole("button", { name: "Top-rated places layer" });
    expect(pill.getAttribute("aria-pressed")).toBe("false");
    // The walker's own tap searches, as it always did.
    fireEvent.click(pill);
    await wait(50);
    expect(pill.getAttribute("aria-pressed")).toBe("true");
    expect(searchNearby).toHaveBeenCalledTimes(1);
    // Tapping the pressed pill turns the layer off, and it stays off.
    fireEvent.click(pill);
    await wait(50);
    expect(pill.getAttribute("aria-pressed")).toBe("false");
    expect(store["traike.layer.rated.v1"]).toBe("off");
  });

  it("a tap on Places searches too, although the saved rated layer is on", async () => {
    render(<WalkPlannerApp />);
    await act(async () => {});
    await wait(2200);
    const places = screen.getByRole("button", { name: "Places layer" });
    expect(places.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(places);
    await wait(50);
    expect(places.getAttribute("aria-pressed")).toBe("true");
    expect(searchNearby).toHaveBeenCalledTimes(1);
  });

  it("has no 'Top-rated places on the map' row and no Full map row in the form", async () => {
    render(<WalkPlannerApp />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Top-rated places on the map" })).toBeNull();
    const fulls = screen.queryAllByRole("button", { name: "Full map" });
    expect(fulls).toHaveLength(1);
    expect(fulls[0].className).not.toContain("tk-bar");
  });
});
