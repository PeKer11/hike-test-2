import { afterEach, describe, expect, it, vi } from "vitest";
import { readFreshPosition } from "@/lib/geo/fresh-fix";

function mockGeo(impl: (ok: PositionCallback, fail: PositionErrorCallback) => void) {
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: impl } });
}
const pos = (lat: number, lng: number, accuracy: number) => ({ coords: { latitude: lat, longitude: lng, accuracy }, timestamp: Date.now() }) as GeolocationPosition;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("readFreshPosition", () => {
  it("returns a good fresh fix", async () => {
    mockGeo((ok) => ok(pos(32.1, 34.8, 20)));
    await expect(readFreshPosition()).resolves.toEqual({ lat: 32.1, lng: 34.8 });
  });

  it("ignores a fix too rough to move the start", async () => {
    mockGeo((ok) => ok(pos(32.1, 34.8, 900)));
    await expect(readFreshPosition()).resolves.toBeNull();
  });

  it("keeps the start on an error", async () => {
    mockGeo((_ok, fail) => fail({ code: 1, message: "denied" } as GeolocationPositionError));
    await expect(readFreshPosition()).resolves.toBeNull();
  });

  it("never waits past its time limit", async () => {
    vi.useFakeTimers();
    mockGeo(() => {});
    const p = readFreshPosition(4_000);
    await vi.advanceTimersByTimeAsync(4_001);
    await expect(p).resolves.toBeNull();
  });
});
