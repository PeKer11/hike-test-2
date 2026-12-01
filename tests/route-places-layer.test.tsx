// The free "places" layer: what it shows, and that it never asks Google anything.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DiscoveryLoader } from "@/lib/walk/discovery-loader";
import type { Attraction } from "@/lib/types";

const searchByText = vi.fn();
const library = { Place: { searchByText, searchNearby: vi.fn() } };
const fakeMap = { getCenter: () => ({ lat: () => 32.1, lng: () => 34.8 }), getBounds: () => undefined, addListener: () => ({ remove: () => {} }) };
vi.mock("@vis.gl/react-google-maps", () => ({
  AdvancedMarker: ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => <button type="button" data-testid="pin" onClick={onClick}>{children}</button>,
  InfoWindow: ({ children }: { children: React.ReactNode }) => <div data-testid="card">{children}</div>,
  useMap: () => fakeMap,
  useMapsLibrary: () => library,
}));

const { RoutePlacesLayer, resetPlacesMemory } = await import("@/components/map/RoutePlacesLayer");

const place = (id: string, name: string, lat: number): Attraction => ({ id, name, coordinates: { lat, lng: 34.8 }, category: "nature", avgVisitMinutes: 10, tags: {} });

beforeEach(resetPlacesMemory);
afterEach(cleanup);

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
    fireEvent.click(screen.getAllByTestId("pin")[0]);
    await act(async () => {});
    expect(screen.getByTestId("card").textContent).toContain("40 מ׳ מהמסלול");
    fireEvent.click(screen.getByRole("button", { name: "להוסיף להליכה" }));
    expect(add).toHaveBeenCalledWith(routePlaces[0].attraction);
    expect(searchByText).not.toHaveBeenCalled();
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
