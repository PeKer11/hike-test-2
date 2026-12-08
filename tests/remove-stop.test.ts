import { describe, expect, it, vi } from "vitest";
import { routeNoStopWalk, stopsAfterRemoval } from "@/lib/walk/remove-stop";
import type { Attraction } from "@/lib/types";

const at = (id: string, tags: Record<string, string> = {}): Attraction => ({ id, name: id, coordinates: { lat: 32, lng: 34 }, category: "museum", avgVisitMinutes: 10, tags });
const origin = { lat: 32.08, lng: 34.78 };
const answer = (minutes: number, theme = "nature") =>
  vi.fn(async (_u: string, init?: RequestInit) => ({ ok: true, json: async () => ({ options: [{ theme, geometry: [origin, { lat: 32.09, lng: 34.78 }], distanceM: 900, minutes, overlapWalked: 0 }], sent: JSON.parse(String(init?.body)) }) }) as Response);

describe("stopsAfterRemoval", () => {
  it("is the last stop only when nothing else is left to visit and there is no finish", () => {
    expect(stopsAfterRemoval([at("a")], "a").last).toBe(true);
    expect(stopsAfterRemoval([at("a"), at("b")], "a").last).toBe(false);
    expect(stopsAfterRemoval([at("a"), at("b")], "a", new Set(["b"])).last).toBe(true);
    expect(stopsAfterRemoval([at("a"), at("end", { destination: "1" })], "a").last).toBe(false);
    expect(stopsAfterRemoval([at("a"), at("b")], "a").kept.map((s) => s.id)).toEqual(["b"]);
  });
});

describe("routeNoStopWalk", () => {
  it("asks for a round trip of at most 20 minutes when there is no set end", async () => {
    const f = answer(14);
    const pick = await routeNoStopWalk({ origin, walkingPaceMinPerKm: 12 }, 60, f);
    expect(pick?.minutes).toBe(14);
    const sent = JSON.parse(String(f.mock.calls[0][1]?.body)).options[0];
    expect(sent.mode).toBe("roundtrip");
    expect(sent.roundTripLengthM).toBeLessThanOrEqual(20 * (1000 / 12));
  });

  it("is never longer than the walk it replaces", async () => {
    expect(await routeNoStopWalk({ origin, walkingPaceMinPerKm: 12 }, 8, answer(14))).toBeNull();
    const f = answer(5);
    await routeNoStopWalk({ origin, walkingPaceMinPerKm: 12 }, 8, f);
    expect(JSON.parse(String(f.mock.calls[0][1]?.body)).options[0].roundTripLengthM).toBeLessThanOrEqual(8 * (1000 / 12));
  });

  it("goes to the set end when the walk ends somewhere else", async () => {
    const f = answer(9, "back");
    const pick = await routeNoStopWalk({ origin, endAnchor: { lat: 32.1, lng: 34.8 }, walkingPaceMinPerKm: 12 }, 60, f);
    expect(pick).not.toBeNull();
    const body = JSON.parse(String(f.mock.calls[0][1]?.body));
    expect(body.options[0].mode).toBe("alternatives");
    expect(body.endAnchor).toEqual({ lat: 32.1, lng: 34.8 });
  });

  it("is null when the service finds nothing", async () => {
    expect(await routeNoStopWalk({ origin, walkingPaceMinPerKm: 12 }, 60, vi.fn(async () => ({ ok: false }) as Response))).toBeNull();
  });
});
