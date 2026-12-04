// The free "places" layer: what it shows, and that it never asks Google anything.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DiscoveryLoader } from "@/lib/walk/discovery-loader";
import type { Attraction } from "@/lib/types";

const searchByText = vi.fn();
const library = { Place: { searchByText, searchNearby: vi.fn() } };
const view: { zoom: number | undefined } = { zoom: undefined };
const moveCamera = vi.fn();
const controlHosts: HTMLElement[] = [];
const fakeMap = {
  getCenter: () => ({ lat: () => 32.1, lng: () => 34.8 }),
  getBounds: () => undefined,
  getZoom: () => view.zoom,
  moveCamera,
  addListener: () => ({ remove: () => {} }),
  controls: { 2: { push: (el: HTMLElement) => controlHosts.push(el), getArray: () => controlHosts, removeAt: (i: number) => void controlHosts.splice(i, 1) } },
};
vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => <button type="button" data-testid="pin" onClick={onClick}>{children}</button>,
  InfoWindow: ({ children }: { children: React.ReactNode }) => <div data-testid="card">{children}</div>,
  useMap: () => fakeMap,
  useMapsLibrary: () => library,
}));

const { RoutePlacesLayer, resetPlacesMemory } = await import("@/components/map/RoutePlacesLayer");

const place = (id: string, name: string, lat: number): Attraction => ({ id, name, coordinates: { lat, lng: 34.8 }, category: "nature", avgVisitMinutes: 10, tags: {} });

beforeEach(() => {
  resetPlacesMemory();
  view.zoom = undefined;
  moveCamera.mockReset();
  controlHosts.length = 0;
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal("google", { maps: { ControlPosition: { TOP_CENTER: 2 } } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the places layer", () => {
  const routePlaces = [
    { attraction: place("a", "Old Well", 32.101), offRouteM: 42, notable: true },
    { attraction: place("b", "City Garden", 32.103), offRouteM: 0, notable: false },
  ];

  it("shows the route's places, and a Google top-rated one only as the Google one", () => {
    const view = render(<RoutePlacesLayer enabled routePlaces={routePlaces} lang="he" />);
    expect(screen.getAllByTestId("pin")).toHaveLength(2);
    view.rerender(<RoutePlacesLayer enabled routePlaces={routePlaces} ratedSpots={[{ name: "City Garden", lat: 32.103, lng: 34.8 }]} lang="he" />);
    expect(screen.getAllByTestId("pin")).toHaveLength(1);
    view.rerender(<RoutePlacesLayer enabled={false} routePlaces={routePlaces} lang="he" />);
    expect(screen.queryByTestId("pin")).toBeNull();
  });

  it("a tap opens our own card; add goes to the walk and Google is never asked", async () => {
    const add = vi.fn();
    render(<RoutePlacesLayer enabled routePlaces={routePlaces} onAddToWalk={add} lang="he" />);
    // Pins come nearest the route first: the 42 m one is second.
    fireEvent.click(screen.getAllByTestId("pin")[1]);
    await act(async () => {});
    expect(screen.getByTestId("card").textContent).toContain("40 מ׳ מהמסלול");
    fireEvent.click(screen.getByRole("button", { name: "להוסיף להליכה" }));
    expect(add).toHaveBeenCalledWith(routePlaces[0].attraction);
    expect(searchByText).not.toHaveBeenCalled();
  });
});

describe("pins on the map", () => {
  const make = (id: string, name: string, category: Attraction["category"], dLat: number, offRouteM?: number) => ({
    attraction: { ...place(id, name, 32.1 + dLat), category },
    offRouteM: offRouteM ?? 20,
    notable: false,
  });

  it("each pin carries its category glyph and stays a small optional-looking circle", () => {
    render(<RoutePlacesLayer enabled routePlaces={[make("f", "Cafe", "food", 0), make("m", "Museum", "museum", 0.01), make("s", "Square", "landmark", 0.02)]} lang="en" />);
    const pins = screen.getAllByTestId("place-marker");
    expect(pins.map((p) => p.getAttribute("data-category"))).toEqual(["food", "museum", "landmark"]);
    // Three different drawings: fork and knife, columns, and the plain pin.
    expect(new Set(pins.map((p) => p.querySelector("svg")!.innerHTML)).size).toBe(3);
    expect(pins[0].className).toContain("h-[22px]");
    expect(pins[0].className).toContain("border-[1.5px]");
  });

  it("pins closer than 32 px become one bubble with a count; a tap lists its places and never moves the camera", () => {
    view.zoom = 17;
    render(<RoutePlacesLayer enabled routePlaces={[make("a", "A", "food", 0), make("b", "B", "food", 0.0001), make("c", "C", "nature", 0.01)]} onAddToWalk={vi.fn()} lang="en" />);
    const bubble = screen.getByTestId("place-cluster");
    expect(bubble.textContent).toBe("2");
    expect(screen.getAllByTestId("place-marker")).toHaveLength(1);
    fireEvent.click(bubble.parentElement!);
    expect(moveCamera).not.toHaveBeenCalled();
    const list = screen.getByTestId("place-cluster-list");
    const rows = screen.getAllByTestId("place-cluster-row");
    expect(rows).toHaveLength(2);
    expect(list.textContent).toContain("Food");
    // A row opens that place's own card and closes the list.
    fireEvent.click(rows[1]);
    expect(screen.queryByTestId("place-cluster-list")).toBeNull();
    expect(screen.getByRole("button", { name: "Add to walk" })).toBeTruthy();
    expect(moveCamera).not.toHaveBeenCalled();
  });

  it("draws at most 12 places", () => {
    view.zoom = 19;
    const many = Array.from({ length: 20 }, (_, n) => make(`p${n}`, `P${n}`, "nature", n * 0.01, n));
    render(<RoutePlacesLayer enabled routePlaces={many} lang="en" />);
    expect(screen.getAllByTestId("place-marker")).toHaveLength(12);
  });

  it("names the 5 route places nearest the route, from zoom 17 only", () => {
    const places = Array.from({ length: 7 }, (_, n) => make(`p${n}`, `Place number ${n} with a long name`, "nature", n * 0.01, n * 10));
    view.zoom = 16;
    const first = render(<RoutePlacesLayer enabled routePlaces={places} lang="en" />);
    expect(screen.queryAllByTestId("place-label")).toHaveLength(0);
    first.unmount();
    view.zoom = 17;
    render(<RoutePlacesLayer enabled routePlaces={places} lang="en" />);
    const labels = screen.getAllByTestId("place-label");
    expect(labels).toHaveLength(5);
    expect(labels[0].textContent!.length).toBeLessThanOrEqual(16);
  });

  it("says once, during a walk, that tapping only shows details; then never again", () => {
    vi.useFakeTimers();
    const places = [make("a", "A", "food", 0)];
    const first = render(<RoutePlacesLayer enabled routePlaces={places} lang="en" hint />);
    expect(controlHosts[0].textContent).toBe("Places near your route. Tapping only shows details.");
    expect(window.localStorage.getItem("traike.placesHint.v1")).toBe("1");
    act(() => void vi.advanceTimersByTime(8000));
    expect(controlHosts).toHaveLength(0);
    first.unmount();
    render(<RoutePlacesLayer enabled routePlaces={places} lang="en" hint />);
    expect(controlHosts).toHaveLength(0);
    vi.useRealTimers();
  });

  it("gives no hint outside a walk, and the Hebrew words in Hebrew", () => {
    const places = [make("a", "A", "food", 0)];
    const quiet = render(<RoutePlacesLayer enabled routePlaces={places} lang="he" />);
    expect(controlHosts).toHaveLength(0);
    quiet.unmount();
    render(<RoutePlacesLayer enabled routePlaces={places} lang="he" hint />);
    expect(controlHosts[0].textContent).toContain("לחיצה רק מראה פרטים");
  });
});

describe("which downloaded places go on the map", () => {
  const route = [{ lat: 32.1, lng: 34.8 }, { lat: 32.12, lng: 34.8 }];

  it("keeps named places beside the route and ahead, leaving out stops and turned-down ones, capped", () => {
    const loader = new DiscoveryLoader();
    loader.setRoute(route, 80);
    const near = (id: string, name: string, lat: number, lng = 34.8005) => ({ ...place(id, name, lat), coordinates: { lat, lng } });
    loader.addPlanStops([near("stop", "A stop", 32.105), near("keep", "Kept", 32.11), near("gone", "Turned down", 32.112), near("far", "Far", 32.11, 34.83), near("blank", " ", 32.113), near("back", "Behind", 32.101)]);
    loader.setState("gone", "dismissed");
    loader.noteWalker(500);
    expect(loader.mapPlaces(new Set(["stop"])).map((p) => p.attraction.id)).toEqual(["keep"]);
    expect(loader.mapPlaces(new Set(), 1)).toHaveLength(1);
  });
});
