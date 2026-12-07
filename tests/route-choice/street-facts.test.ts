import { describe, expect, it, vi } from "vitest";

import { detectDefects } from "@/lib/aligner/detectors";
import { chooseRoute, disqualifier } from "@/lib/route-choice";
import { detourMinutes, measureStreets, parseStreets, streetQuery } from "@/lib/route-choice/street-facts";
import { summarize, summaryLine } from "@/lib/route-choice/summary";
import { parseBackWays } from "@/lib/walk/back-ways";

import { feat, stop } from "../aligner/helpers";
import { cand } from "./helpers";

// ~111 m per 0.001 degree of latitude, near the equator.
const at = (lat: number, lng = 0) => ({ lat, lng });
const line = Array.from({ length: 21 }, (_, i) => at(i * 0.0002)); // 444 m north
const alley = (tags: Record<string, string>) => parseBackWays([{ type: "way", tags, geometry: [{ lat: 0.0022, lon: 0 }, { lat: 0.0036, lon: 0 }] }]);
const walk = (geometry = line) => ({ features: feat([stop("a"), stop("b")], { km: 0.444 }), geometry, waypoints: [at(0), at(0.002), at(0.004)] });

describe("back-ways reach the features", () => {
  it("measures metres, per leg into each stop, and private metres", async () => {
    const w = walk();
    await measureStreets([w], async () => alley({ highway: "footway", access: "private" }));
    expect(w.features.backWayM).toBeGreaterThan(100);
    expect(w.features.privateM).toBeGreaterThan(100);
    expect(w.features.backWayShare).toBeGreaterThan(0.2);
    expect(w.features.stops[0].legBackWayM).toBe(0);
    expect(w.features.stops[1].legBackWayM).toBeGreaterThan(100);
  });
  it("a plain alley or foot=yes is not private", async () => {
    for (const [k, tags] of ([{ highway: "service", service: "alley" }, { highway: "footway", access: "private", foot: "yes" }, { highway: "residential", access: "destination" }] as Array<Record<string, string>>).entries()) {
      // A new line each time: the lookup is cached by line.
      const w = walk([...line, at(0.0041 + k * 0.0001)]);
      await measureStreets([w], async () => alley(tags));
      expect(w.features.privateM ?? 0).toBe(0);
    }
  });
  it("one query for all walks, within 60 points, cached by line", async () => {
    const fetchWays = vi.fn<(line: unknown[]) => Promise<never[]>>(async () => []);
    const long = Array.from({ length: 500 }, (_, i) => at(0.1 + i * 0.00001));
    await measureStreets([walk(long), walk(long.map((p) => at(p.lat, 0.0001)))], fetchWays);
    await measureStreets([walk(long), walk(long.map((p) => at(p.lat, 0.0001)))], fetchWays);
    expect(fetchWays).toHaveBeenCalledTimes(1);
    expect(fetchWays.mock.calls[0][0].length).toBeLessThanOrEqual(60);
  });
  it("a failed lookup is unknown, never 0, and the judge is told so", async () => {
    const w = walk(line.map((p) => at(p.lat + 1)));
    await measureStreets([w], async () => {
      throw new Error("overpass down");
    });
    expect(w.features.backWayM).toBeUndefined();
    expect(w.features.alleysUnchecked).toBe(true);
    const s = summarize("A", w.features, ["x", "y"], []);
    expect(s).toMatchObject({ alleys: "not checked" });
    expect(summaryLine(s)).toContain("alleys: not checked");
  });
  it("thresholds follow the street setting and the night", () => {
    const fires = (m: number, streetLevel?: "shortest" | "balanced" | "main", night = false) => detectDefects(feat([stop("a")], { backWayM: m, backWayShare: 0.001, km: 30 }, { streetLevel, night })).some((d) => d.code === "back_way");
    expect([fires(500, "shortest"), fires(500, "shortest", true)]).toEqual([false, false]);
    expect([fires(81), fires(79), fires(41, "balanced", true)]).toEqual([true, false, true]);
    expect([fires(41, "main"), fires(39, "main")]).toEqual([true, false]);
    expect([fires(26, "main", true), fires(24, "main", true)]).toEqual([true, false]);
  });
  it("30 m of private way cannot win", async () => {
    expect(disqualifier(cand("B", ["a"], { privateM: 30 }), [])).toBe("private_way");
    expect(disqualifier(cand("B", ["a"], { privateM: 29 }), [])).toBeNull();
    const r = await chooseRoute({ a: cand("A", ["a"]), requiredIds: [], judge: null, makeB: async () => ({ candidate: cand("B", ["b"]) }), enrich: async (all) => void (all[1].features.privateM = 40) });
    expect(r.log.dropped).toEqual([{ label: "B", reason: "private_way" }]);
  });
  it("detour minutes per stop come from the route legs", () => {
    const out = line.concat([...line].reverse());
    const d = detourMinutes(["a", "b"], out, [at(0), at(0.004), at(0.002), at(0)], 12);
    expect(d.a).toBeGreaterThan(d.b);
  });
});

describe("osmInterest from the same lookup", () => {
  const tagged = (lat: number, tags: Record<string, string>, center = false) =>
    center ? { type: "way", id: 1, center: { lat, lon: 0 }, tags } : { type: "node", id: 2, lat, lon: 0, tags };
  it("one query asks for back-ways and the notable places at the stops", () => {
    const q = streetQuery(line, [at(0.002), at(0.004)]);
    expect(q).toContain('way["highway"="corridor"]');
    for (const t of ["wikidata", "wikipedia", "heritage", "historic"]) expect(q).toContain(`nwr["${t}"]`);
    expect(q).toContain('nwr["tourism"~"^(attraction|artwork|viewpoint)$"]');
    expect(q).toContain("0.00200,0.00000,0.00400,0.00000");
    expect(q.match(/out /g)).toHaveLength(2);
  });
  it("a stop gets the interest of a tagged place at it; a looked-at stop with none gets 0", async () => {
    const w = walk([...line, at(0.0049)]);
    const fetch = vi.fn(async () => parseStreets([tagged(0.002, { wikidata: "Q1", historic: "monument" }, true), tagged(0.0045, { tourism: "artwork" })] as never));
    await measureStreets([w], fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(w.features.stops[0].interest).toBeCloseTo(0.7);
    expect(w.features.stops[1].interest).toBe(0);
  });
  it("unknown stays undefined: a failed lookup, a plain back-way list, or a capped answer", async () => {
    const a = walk([...line, at(0.0051)]);
    await measureStreets([a], async () => {
      throw new Error("down");
    });
    expect(a.features.stops.map((s) => s.interest)).toEqual([undefined, undefined]);
    const b = walk([...line, at(0.0052)]);
    await measureStreets([b], async () => []);
    expect(b.features.stops.map((s) => s.interest)).toEqual([undefined, undefined]);
    const many = Array.from({ length: 500 }, () => tagged(0.3, { historic: "yes" }));
    expect(parseStreets(many as never).interest).toBeUndefined();
  });
  it("keeps only a number: no tags, names or ids", () => {
    const d = parseStreets([tagged(0.002, { wikidata: "Q1", name: "Somewhere" })] as never);
    expect(d.interest).toEqual([{ at: at(0.002), interest: 0.5 }]);
  });
});
