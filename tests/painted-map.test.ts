// The map we paint ourselves: the tile decoder, what counts as water / park / road, and the frame a walk is drawn in.
import { describe, expect, it } from "vitest";

import { areaOf, arrowsOn, frameFor, project, roadOf, tilesFor } from "@/lib/map/paint-map";
import { decodeTile } from "@/lib/map/vector-tiles";

// A minimal Mapbox Vector Tile writer, enough to hand the decoder known bytes.
const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...varint(Math.floor(n / 128))]);
const zig = (n: number) => (n < 0 ? -n * 2 - 1 : n * 2);
const field = (id: number, bytes: number[]) => [...varint(id * 8 + 2), ...varint(bytes.length), ...bytes];
const num = (id: number, n: number) => [...varint(id * 8), ...varint(n)];
const str = (s: string) => [...new TextEncoder().encode(s)];
const move = (x: number, y: number) => [...varint((1 << 3) | 1), ...varint(zig(x)), ...varint(zig(y))];
const line = (...d: [number, number][]) => [...varint((d.length << 3) | 2), ...d.flatMap(([x, y]) => [...varint(zig(x)), ...varint(zig(y))])];
const CLOSE = varint((1 << 3) | 7);
const feature = (type: number, tags: number[], geometry: number[]) => field(2, [...field(2, tags.flatMap(varint)), ...num(3, type), ...field(4, geometry)]);
const layer = (name: string, features: number[][], keys: string[], values: string[]) =>
  field(3, [...num(15, 2), ...field(1, str(name)), ...features.flat(), ...keys.flatMap((k) => field(3, str(k))), ...values.flatMap((v) => field(4, field(1, str(v)))), ...num(5, 4096)]);

describe("decodeTile", () => {
  const tile = decodeTile(
    new Uint8Array([
      ...layer("water", [feature(3, [0, 0], [...move(10, 10), ...line([100, 0], [0, 100], [-100, 0]), ...CLOSE])], ["class"], ["ocean"]),
      ...layer("transportation", [feature(2, [0, 0], [...move(0, 0), ...line([300, 200]), ...move(-50, -50), ...line([-20, 5])])], ["class"], ["primary"]),
      ...layer("place", [feature(1, [0, 0], move(5, 6))], ["name:he"], ["יפו"]),
      ...layer("aeroway", [feature(1, [], move(1, 1))], [], []),
    ]),
  );

  it("reads a closed ring, with moves relative to the last point", () => {
    expect(tile.water.extent).toBe(4096);
    expect(tile.water.features[0]).toEqual({ type: 3, tags: { class: "ocean" }, parts: [[[10, 10], [110, 10], [110, 110], [10, 110], [10, 10]]] });
  });

  it("reads a line in two parts", () => {
    expect(tile.transportation.features[0].parts).toEqual([[[0, 0], [300, 200]], [[250, 150], [230, 155]]]);
  });

  it("reads Hebrew names and skips layers the painter does not use", () => {
    expect(tile.place.features[0].tags["name:he"]).toBe("יפו");
    expect(tile.aeroway).toBeUndefined();
  });

  it("throws on a cut-off tile instead of drawing half of it", () => {
    expect(() => decodeTile(new Uint8Array(field(3, str("water")).slice(0, -2)))).toThrow();
  });
});

describe("what gets painted", () => {
  const f = (type: number, tags: Record<string, string>) => ({ type, tags, parts: [] });
  it("knows water, beach and park", () => {
    expect(areaOf("water", f(3, { class: "ocean" }))).toBe("water");
    expect(areaOf("water", f(3, { class: "river", brunnel: "tunnel" }))).toBeNull();
    expect(areaOf("landcover", f(3, { class: "sand" }))).toBe("beach");
    expect(areaOf("landuse", f(3, { class: "park" }))).toBe("park");
    // Fields and meadows stay plain land, forest is its own pale green, a park keeps the park green.
    expect(areaOf("landcover", f(3, { class: "farmland", subclass: "farmland" }))).toBeNull();
    expect(areaOf("landcover", f(3, { class: "grass", subclass: "meadow" }))).toBeNull();
    expect(areaOf("landcover", f(3, { class: "wood", subclass: "forest" }))).toBe("wood");
    expect(areaOf("landcover", f(3, { class: "grass", subclass: "park" }))).toBe("park");
  });
  it("knows a main road from a street and a path", () => {
    expect([roadOf(f(2, { class: "primary" })), roadOf(f(2, { class: "minor" })), roadOf(f(2, { class: "path" }))]).toEqual(["avenue", "street", "paths"]);
  });
});

describe("frameFor", () => {
  const walk = [{ lat: 32.062, lng: 34.764 }, { lat: 32.0527, lng: 34.7517 }];
  const frame = frameFor(walk, 344, 112, { x: 20, top: 16, bottom: 26 })!;

  it("keeps every point of the walk inside the card's margins", () => {
    for (const p of walk) {
      const [x, y] = project(p);
      const px = x * frame.world - frame.left;
      const py = y * frame.world - frame.top;
      expect(px).toBeGreaterThanOrEqual(19.9);
      expect(px).toBeLessThanOrEqual(324.1);
      expect(py).toBeGreaterThanOrEqual(15.9);
      expect(py).toBeLessThanOrEqual(86.1);
    }
  });

  it("needs only a few tiles for one card", () => {
    const tiles = tilesFor(frame);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(9);
  });

  it("has no frame for a walk without points", () => {
    expect(frameFor([], 344, 112, { x: 20, top: 16, bottom: 26 })).toBeNull();
  });
});

describe("arrowsOn", () => {
  it("points along the line and keeps off the stops", () => {
    const arrows = arrowsOn([[0, 0], [300, 0]], [[150, 0]]);
    expect(arrows.length).toBeGreaterThan(1);
    for (const a of arrows) {
      // The arrow art points up, so "east" is a quarter turn.
      expect(a.angle).toBeCloseTo(Math.PI / 2);
      expect(Math.abs(a.x - 150)).toBeGreaterThan(8);
    }
  });
});
