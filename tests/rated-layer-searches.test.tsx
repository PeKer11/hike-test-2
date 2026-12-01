// The rated-places layer costs money per search: these count the real searchNearby calls.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const searchNearby = vi.fn(async () => ({ places: [] }));
const library = { Place: { searchNearby }, SearchNearbyRankPreference: { POPULARITY: 1 } };
let centre = { lat: 32.1, lng: 34.8 };
let zoom = 15;
const listeners: Record<string, Array<() => void>> = {};
const fakeMap = {
  getCenter: () => ({ lat: () => centre.lat, lng: () => centre.lng }),
  getZoom: () => zoom,
  getBounds: () => undefined,
  addListener: (name: string, fn: () => void) => {
    (listeners[name] ??= []).push(fn);
    return { remove: () => (listeners[name] = listeners[name].filter((f) => f !== fn)) };
  },
};
vi.mock("@vis.gl/react-google-maps", () => ({ AdvancedMarker: () => null, InfoWindow: () => null, useMap: () => fakeMap, useMapsLibrary: () => library }));
vi.mock("@/lib/social/flag", () => ({ socialEnabled: () => false, notableEnabled: () => false }));

const { GoogleRecommendedLayer, resetRatedMemory } = await import("@/components/map/GoogleRecommendedLayer");
const { AUTO_SEARCHES_PER_SESSION } = await import("@/lib/places/nearby-search");

const storage = () => {
  let store: Record<string, string> = {};
  return { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k], clear: () => void (store = {}) };
};
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const idle = () => act(async () => listeners.idle?.forEach((f) => f()));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", storage());
  vi.stubGlobal("sessionStorage", storage());
  searchNearby.mockClear();
  resetRatedMemory();
  centre = { lat: 32.1, lng: 34.8 };
  zoom = 15;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("rated-places layer: when it searches", () => {
  it("off, covered, unplaced camera or zoomed out: no search", async () => {
    const view = render(<GoogleRecommendedLayer enabled={false} />);
    await wait(2000);
    view.rerender(<GoogleRecommendedLayer enabled paused />);
    await wait(2000);
    view.rerender(<GoogleRecommendedLayer enabled cameraPlaced={false} />);
    await wait(2000);
    zoom = 11;
    view.rerender(<GoogleRecommendedLayer enabled />);
    await wait(2000);
    expect(searchNearby).not.toHaveBeenCalled();
  });

  it("first display searches exactly once", async () => {
    render(<GoogleRecommendedLayer enabled lang="he" />);
    await wait(1600);
    expect(searchNearby).toHaveBeenCalledTimes(1);
    centre = { lat: 32.2, lng: 34.8 };
    await idle();
    await wait(1600);
    expect(searchNearby).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "חיפוש באזור הזה" }));
    await wait(5);
    expect(searchNearby).toHaveBeenCalledTimes(2);
  });

  it("off and on again in the same area is answered from memory", async () => {
    const view = render(<GoogleRecommendedLayer enabled />);
    await wait(1600);
    view.rerender(<GoogleRecommendedLayer enabled={false} />);
    view.rerender(<GoogleRecommendedLayer enabled tapTick={1} />);
    await wait(2000);
    await idle();
    await wait(2000);
    expect(searchNearby).toHaveBeenCalledTimes(1);
  });

  it("a walk starting near the planning map's search costs nothing; far from it, it only offers to search", async () => {
    const view = render(<GoogleRecommendedLayer enabled />);
    await wait(1600);
    view.unmount();
    searchNearby.mockClear();
    centre = { lat: 32.1005, lng: 34.8 };
    render(<GoogleRecommendedLayer enabled />);
    await wait(61_000);
    expect(searchNearby).not.toHaveBeenCalled();
  });

  it("puts search-this-area in the pill row's slot", async () => {
    const slot = document.body.appendChild(document.createElement("span"));
    render(<GoogleRecommendedLayer enabled lang="he" searchSlot={slot} />);
    await wait(1600);
    centre = { lat: 32.2, lng: 34.8 };
    await idle();
    await wait(1600);
    expect(slot.textContent).toBe("חיפוש באזור הזה");
    slot.remove();
  });

  it("the walker's own tap searches at once, even zoomed out", async () => {
    zoom = 10;
    render(<GoogleRecommendedLayer enabled tapTick={1} />);
    await wait(5);
    expect(searchNearby).toHaveBeenCalledTimes(1);
  });

  it("automatic searches have their own session cap, and blocked storage means none", async () => {
    for (let i = 0; i < AUTO_SEARCHES_PER_SESSION + 2; i += 1) {
      centre = { lat: 32.1 + i * 0.1, lng: 34.8 };
      render(<GoogleRecommendedLayer enabled />);
      await wait(61_000);
      cleanup();
    }
    expect(searchNearby).toHaveBeenCalledTimes(AUTO_SEARCHES_PER_SESSION);
    searchNearby.mockClear();
    resetRatedMemory();
    vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); } });
    render(<GoogleRecommendedLayer enabled />);
    await wait(2000);
    expect(searchNearby).not.toHaveBeenCalled();
  });
});
