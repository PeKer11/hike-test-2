import { describe, expect, it, vi } from "vitest";
import { resolveChat } from "@/lib/walk/chat/reply";

vi.mock("server-only", () => ({}));

describe("toilets on a walk", () => {
  it("says plainly that none is marked, and where one usually is", () => {
    const reply = resolveChat({ intent: "find", amenity: "toilets" }, { stops: [], amenities: [], position: { lat: 32, lng: 34 } }, "he");
    expect(reply.text).toContain("אין שירותים ציבוריים מסומנים");
    expect(reply.actions).toEqual([]);
  });

  it("asks the map data for toilet buildings too, and drops a private one", async () => {
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body?: unknown }) => {
      bodies.push(decodeURIComponent(String(init.body)));
      return new Response(JSON.stringify({ elements: [
        { type: "node", id: 1, lat: 32.08, lon: 34.78, tags: { amenity: "toilets", access: "private" } },
        { type: "way", id: 2, center: { lat: 32.081, lon: 34.78 }, tags: { amenity: "toilets" } },
      ] }));
    }));
    const { fetchPlacesAround } = await import("@/lib/attractions/overpass-client");
    const places = await fetchPlacesAround({ lat: 32.08, lng: 34.78 }, 300);
    expect(bodies.join(" ")).toContain('way["amenity"="toilets"]');
    expect(JSON.stringify(places)).toContain("osm-way-2");
    expect(JSON.stringify(places)).not.toContain("osm-node-1");
    vi.unstubAllGlobals();
  });
});
