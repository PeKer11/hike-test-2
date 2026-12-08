import { act, cleanup, render, screen } from "@testing-library/react";
import { lazy, Suspense, type ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// next/dynamic as React.lazy, so the swap between the two maps can be watched.
vi.mock("next/dynamic", () => ({
  default: (load: () => Promise<{ default: ComponentType<object> }>) => {
    const C = lazy(load);
    return (p: object) => (
      <Suspense fallback={null}>
        <C {...p} />
      </Suspense>
    );
  },
}));
vi.mock("@/components/map/GoogleMapView", () => ({ default: () => <div data-testid="google-map" /> }));
vi.mock("@/components/map/MapView", () => ({ default: () => <div data-testid="leaflet-map" /> }));

beforeEach(() => {
  vi.resetModules();
  delete window.gm_authFailure;
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("a rejected Google key", () => {
  it("swaps the Google map for the Leaflet map instead of crashing", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY", "test-key");
    vi.stubEnv("NEXT_PUBLIC_MAP_PROVIDER", "");
    const { DynamicMap } = await import("@/components/map/DynamicMap");
    const Map = DynamicMap as unknown as ComponentType<object>;
    render(<Map />);
    expect(await screen.findByTestId("google-map")).toBeTruthy();
    expect(typeof window.gm_authFailure).toBe("function");

    act(() => window.gm_authFailure?.());

    expect(await screen.findByTestId("leaflet-map")).toBeTruthy();
    expect(screen.queryByTestId("google-map")).toBeNull();
  });

  it("swaps the map when Google shows its own error page without calling gm_authFailure (a spent daily quota, for one)", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY", "test-key");
    vi.stubEnv("NEXT_PUBLIC_MAP_PROVIDER", "");
    const { DynamicMap } = await import("@/components/map/DynamicMap");
    const Map = DynamicMap as unknown as ComponentType<object>;
    render(<Map />);
    const google = await screen.findByTestId("google-map");

    // What Maps JS puts in the map's box: "Oops! Something went wrong."
    await act(async () => {
      google.innerHTML = '<div class="gm-err-container"><div class="gm-err-content"><div class="gm-err-title">Oops! Something went wrong.</div></div></div>';
      await Promise.resolve();
    });

    expect(await screen.findByTestId("leaflet-map")).toBeTruthy();
    expect(screen.queryByTestId("google-map")).toBeNull();
  });

  it("keeps a handler that was already there", async () => {
    const before = vi.fn();
    window.gm_authFailure = before;
    const { watchGoogleKey } = await import("@/lib/map/google-auth");
    watchGoogleKey();
    watchGoogleKey();
    window.gm_authFailure?.();
    expect(before).toHaveBeenCalledTimes(1);
  });

  it("is why the map crashed: Google turns its methods into no-ops, then a Line's setPath reads 'setAt' of undefined", () => {
    // Modeled on the Maps JS 3.67 Polyline: the path lives in an MVCObject value read with get().
    class MVCObject {
      set(k: string, v: unknown) {
        (this as Record<string, unknown>)[k] = v;
      }
      get(k: string) {
        return (this as Record<string, unknown>)[k];
      }
    }
    class Polyline extends MVCObject {
      constructor() {
        super();
        this.set("latLngs", { setAt: () => undefined });
      }
      setPath() {
        (this.get("latLngs") as { setAt: (i: number, v: unknown) => void }).setAt(0, []);
      }
    }
    expect(() => new Polyline().setPath()).not.toThrow();
    // What Maps JS does on a rejected key, for each class on google.maps (MVCObject is one; the Polyline base is not).
    for (const k of Object.getOwnPropertyNames(MVCObject.prototype)) {
      (MVCObject.prototype as unknown as Record<string, unknown>)[k] = () => undefined;
    }
    expect(() => new Polyline().setPath()).toThrow(/reading 'setAt'/);
  });
});
