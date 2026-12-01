/** R6-5 E2/E3/E4: the "What's around" screen. The map and the search are injected; everything else is the real screen. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeMap = vi.hoisted(() => ({ panTo: vi.fn() }));
vi.mock("@vis.gl/react-google-maps", () => ({ APIProvider: ({ children }: { children: unknown }) => children, Map: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, AdvancedMarker: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, useMap: () => fakeMap, useMapsLibrary: () => null }));
vi.mock("@/components/map/GoogleMapView", () => ({ Line: ({ path }: { path: unknown[] }) => <div data-testid="route-line" data-points={path.length} /> }));
vi.mock("@/components/map/GooglePlaceCard", () => ({ GooglePlaceCard: ({ placeId }: { placeId?: string }) => <div data-testid="google-card">{placeId}</div> }));
let social = false;
let notable = false;
vi.mock("@/lib/social/flag", () => ({ socialEnabled: () => social, notableEnabled: () => notable }));

import { ExploreScreen, GoogleExploreMap, type ExploreMapProps, type ExploreSearch } from "@/components/explore/ExploreScreen";
import type { NearbyPlace } from "@/lib/places/nearby-search";

const CENTER = { lat: 32.08, lng: 34.78 };
const place = (id: string, name: string, group: NearbyPlace["group"], rating: number, ratingCount: number, distM: number, lat = 32.081): NearbyPlace => ({ placeId: id, name, group, rating, ratingCount, distM, lat, lng: 34.78 });
const PLACES = [place("p1", "קפה נחת", "food", 4.7, 1240, 350), place("p2", "פלאפל", "food", 4.5, 300, 600), place("p3", "גן מאיר", "nature", 4.6, 900, 500), place("p4", "מוזיאון", "culture", 4.4, 200, 800), place("p5", "בית קפה 2", "food", 4.2, 80, 900), place("p6", "מצפה רחוק", "sights", 4.9, 300, 2500, 32.1)];

let mapProps: ExploreMapProps | null;
const renderMap = (p: ExploreMapProps) => {
  mapProps = p;
  return <div data-testid="explore-map" />;
};
let search: ReturnType<typeof vi.fn> & ExploreSearch;
beforeEach(() => {
  mapProps = null;
  social = false;
  notable = false;
  fakeMap.panTo.mockClear();
  search = vi.fn(async () => ({ ok: true as const, places: PLACES })) as never;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ places: [] }))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(extra: Partial<Parameters<typeof ExploreScreen>[0]> = {}) {
  const onAddToWalk = vi.fn();
  render(<ExploreScreen lang="he" center={CENTER} onClose={vi.fn()} onAddToWalk={onAddToWalk} search={search} renderMap={renderMap} {...extra} />);
  await act(async () => {});
  return { onAddToWalk };
}

describe("What's around", () => {
  it("one search on open; rows show the rating, the reviews and the distance with numbers isolated", async () => {
    await open();
    expect(search).toHaveBeenCalledTimes(1);
    const row = screen.getAllByTestId("explore-row").find((r) => r.textContent?.includes("קפה נחת"))!;
    expect(row.textContent).toContain("4.7");
    expect(row.textContent).toContain("1,240 ביקורות");
    expect([...row.querySelectorAll("bdi")].map((b) => b.textContent)).toEqual(expect.arrayContaining(["4.7", "1,240", "350"]));
    expect(screen.getByText("נתונים: Google Maps")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "מה יש סביבי" }).getAttribute("dir")).toBe("rtl");
  });

  it("'search this area' shows only after the map moved more than 30% of the radius, and a tap makes one call", async () => {
    await open();
    act(() => mapProps!.onCenterChange({ lat: CENTER.lat + 0.003, lng: CENTER.lng })); // ~330 m: under 450
    expect(screen.queryByRole("button", { name: "חיפוש באזור הזה" })).toBeNull();
    act(() => mapProps!.onCenterChange({ lat: CENTER.lat + 0.006, lng: CENTER.lng })); // ~670 m
    fireEvent.click(screen.getByRole("button", { name: "חיפוש באזור הזה" }));
    await act(async () => {});
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][0]).toEqual({ lat: CENTER.lat + 0.006, lng: CENTER.lng });
  });

  it("a chip filters on the device when at least 3 places are left, and asks once more when fewer are", async () => {
    await open();
    fireEvent.click(screen.getByRole("tab", { name: "אוכל" }));
    expect(search).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId("explore-row")).toHaveLength(3);
    fireEvent.click(screen.getByRole("tab", { name: "טבע" }));
    await act(async () => {});
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][1]).toMatchObject({ group: "nature" });
  });

  it("the two sorts order the list differently", async () => {
    await open();
    const names = () => screen.getAllByTestId("explore-row").map((r) => r.querySelector("span[dir]")?.textContent);
    const recommended = names();
    fireEvent.click(screen.getByRole("radio", { name: "הכי גבוה" }));
    expect(names()).not.toEqual(recommended);
    expect(names()[0]).toBe("מצפה רחוק");
    expect(recommended[0]).not.toBe("מצפה רחוק");
  });

  it("'+ הוספה להליכה' adds the place by its Google id, with no rating on it", async () => {
    const { onAddToWalk } = await open();
    fireEvent.click(screen.getByRole("button", { name: "הוספה להליכה: גן מאיר" }));
    const added = onAddToWalk.mock.calls[0][0];
    expect(added.id).toBe("google-p3");
    expect(JSON.stringify(added)).not.toContain("4.6");
    expect(JSON.stringify(added)).not.toContain("rating");
  });

  it("a row opens the place: the add button and Google's own card with the reviews", async () => {
    await open();
    fireEvent.click(screen.getByText("גן מאיר"));
    expect(screen.getByTestId("google-card").textContent).toBe("p3");
    expect(screen.getByRole("button", { name: /הוספה להליכה/ })).toBeTruthy();
  });

  it("during a walk the sheet opens at peek and lists only places near the route (E3)", async () => {
    search = vi.fn(async () => ({ ok: true as const, places: [place("near", "ליד המסלול", "food", 4.5, 100, 100, 32.0801), place("far", "רחוק", "food", 4.9, 900, 1400, 32.095)] })) as never;
    await open({ route: [CENTER, { lat: 32.0805, lng: 34.78 }] });
    expect(screen.getByTestId("walk-hud").getAttribute("data-sheet")).toBe("peek");
    const rows = screen.getAllByTestId("explore-row").map((r) => r.textContent);
    expect(rows.some((r) => r?.includes("ליד המסלול"))).toBe(true);
    expect(rows.some((r) => r?.includes("רחוק"))).toBe(false);
  });

  it("with the community layer on but no picks here, there is no 'מומלצי מטיילים' chip (E4)", async () => {
    social = true;
    await open();
    await act(async () => {});
    expect(screen.queryByRole("tab", { name: "מומלצי מטיילים" })).toBeNull();
  });
});

import { renderHook } from "@testing-library/react";
import { WalkHud } from "@/components/walk/WalkHud";
import { WalkChatBox } from "@/components/walk/WalkChatBox";
import { useWalkChat } from "@/lib/hooks/useWalkChat";

describe("during a walk (E3)", () => {
  it("the open walk sheet has a button that opens What's around", () => {
    const onExplore = vi.fn();
    render(<WalkHud lang="he" alert={null} stats={null} onExplore={onExplore} onDetails={() => {}} onEndWalk={() => {}} />);
    expect(screen.queryByRole("button", { name: "מה יש סביבי" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "הרחבה או כיווץ" }));
    fireEvent.click(screen.getByRole("button", { name: "מה יש סביבי" }));
    expect(onExplore).toHaveBeenCalledTimes(1);
  });

  it("'+' on a place mid-walk is one add-stop card with אשר / לא, nothing changes before", () => {
    const onAction = vi.fn();
    const ctx = { stops: [{ id: "a", name: "A", pinned: false }], amenities: [], position: { lat: 32.08, lng: 34.78 } };
    const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, getContext: () => ctx, onAction }));
    act(() => result.current.propose({ name: "קפה נחת", coordinates: { lat: 32.081, lng: 34.78 }, category: "food" }));
    const cards = result.current.messages.filter((m) => m.actions.some((a) => a.kind === "proposal"));
    expect(cards).toHaveLength(1);
    expect(onAction).not.toHaveBeenCalled();
    render(<WalkChatBox chat={result.current} lang="he" open onOpenChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "אשר" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "לא" })).toBeTruthy();
  });
});

describe("the map and the walker's position (review M6, S5, S8)", () => {
  const mapAt = (center: { lat: number; lng: number }, recenterTick: number, extra: Partial<ExploreMapProps> = {}) => (
    <GoogleExploreMap center={center} places={[]} selected={null} recenterTick={recenterTick} onCenterChange={() => {}} onSelect={() => {}} {...extra} />
  );

  it("after the recenter button, later GPS updates do not pan the map again", () => {
    const { rerender } = render(mapAt(CENTER, 0));
    rerender(mapAt(CENTER, 1));
    expect(fakeMap.panTo).toHaveBeenCalledTimes(1);
    rerender(mapAt({ lat: 32.09, lng: 34.78 }, 1));
    rerender(mapAt({ lat: 32.091, lng: 34.78 }, 1));
    expect(fakeMap.panTo).toHaveBeenCalledTimes(1);
    rerender(mapAt({ lat: 32.092, lng: 34.78 }, 2));
    expect(fakeMap.panTo).toHaveBeenLastCalledWith({ lat: 32.092, lng: 34.78 });
  });

  it("the walker's own layers are asked once per search point, not on every position", async () => {
    notable = true;
    const props = { lang: "he" as const, onClose: vi.fn(), onAddToWalk: vi.fn(), search, renderMap };
    const { rerender } = render(<ExploreScreen {...props} center={CENTER} />);
    await act(async () => {});
    for (const lat of [32.0801, 32.0802, 32.0803]) rerender(<ExploreScreen {...props} center={{ lat, lng: 34.78 }} />);
    await act(async () => {});
    expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u).startsWith("/api/places/notable"))).toHaveLength(1);
  });

  it("during a walk the map is given the route and the walker's position, and draws both", async () => {
    const route = [CENTER, { lat: 32.0805, lng: 34.78 }];
    await open({ route, walker: CENTER });
    expect(mapProps).toMatchObject({ route, walker: CENTER });
    cleanup();
    // With no GPS position there is no dot: the walk's start is not where the walker is.
    await open({ route });
    expect(mapProps!.walker).toBeUndefined();
    cleanup();
    render(mapAt(CENTER, 0, { route, walker: CENTER }));
    expect(screen.getByTestId("route-line").getAttribute("data-points")).toBe("2");
    expect(screen.getByTestId("explore-walker")).toBeTruthy();
  });

  it("the phone's Back button closes the screen", async () => {
    const onClose = vi.fn();
    await open({ onClose });
    expect(window.history.state?.traikeExplore).toBe(true);
    act(() => {
      window.history.replaceState(null, "");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closed from inside, it takes its history entry away so Back does not need two presses", async () => {
    const back = vi.spyOn(window.history, "back");
    await open();
    cleanup();
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });
});
