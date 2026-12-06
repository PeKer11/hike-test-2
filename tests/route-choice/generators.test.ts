import { describe, expect, it } from "vitest";

import { chooseRoute } from "@/lib/route-choice";
import { routeChoiceFlags } from "@/lib/route-choice/flags";
import { mixSwap, onePlus, oneLess, type GenStop, type GenWalk } from "@/lib/route-choice/generators";

import { cand } from "./helpers";

// ~111 m per 0.001 degree.
const at = (lat: number, lng = 0) => ({ lat, lng });
const s = (id: string, lat: number, lng = 0, over: Partial<GenStop> = {}): GenStop => ({ id, category: "park", coordinates: at(lat, lng), visitMin: 10, interest: 0.5, ...over });
const walk = (stops: GenStop[], loop = true): GenWalk => ({ origin: at(0), stops, loop });

describe("D+ one more", () => {
  const w = walk([s("a", 0.005), s("b", 0.01)], false);
  it("adds the best interest per extra minute, where it costs least", () => {
    const pool = [s("near", 0.0075, 0.0005, { interest: 0.5 }), s("far", 0.0075, 0.02, { interest: 0.9 })];
    expect(onePlus(w, pool, 60, 12)).toEqual(["a", "near", "b"]);
  });
  it("nothing when it does not fit the spare time, or the place is excluded or already in", () => {
    expect(onePlus(w, [s("near", 0.0075, 0.0005)], 5, 12)).toBeNull();
    expect(onePlus(w, [s("x", 0.0075, 0, { excluded: true }), s("a", 0.005)], 60, 12)).toBeNull();
  });
});

describe("D- shorter", () => {
  it("drops the biggest detour that is not required", () => {
    const w = walk([s("a", 0.005), s("side", 0.007, 0.01), s("b", 0.01)], false);
    expect(oneLess(w)).toEqual(["a", "b"]);
    const pinned = walk([s("a", 0.005), s("side", 0.007, 0.01, { required: true }), s("b", 0.01)], false);
    expect(oneLess(pinned)).not.toContain(undefined);
    expect(oneLess(pinned)).toContain("side");
    expect(oneLess(walk([s("a", 0.005)]))).toBeNull();
  });
});

describe("Dmix", () => {
  it("swaps a repeated kind for the nearest place of a missing kind", () => {
    const w = walk([s("p1", 0.005), s("p2", 0.01), s("m", 0.012, 0, { category: "museum" })]);
    const pool = [s("v-far", 0.03, 0, { category: "viewpoint" }), s("v-near", 0.0105, 0, { category: "viewpoint" }), s("m2", 0.01, 0, { category: "museum" })];
    expect(mixSwap(w, pool)).toEqual(["p1", "v-near", "m"]);
    expect(mixSwap(w, [s("m2", 0.01, 0, { category: "museum" })])).toBeNull();
  });
});

describe("generators flag and chooseRoute", () => {
  it("off by default", () => {
    expect(routeChoiceFlags({}).generators).toBe(false);
    expect(routeChoiceFlags({ ROUTE_GENERATORS: "1" }).generators).toBe(true);
  });
  it("extra walks are tried, logged, and at most 4 survive", async () => {
    const more = (["D+", "D-", "Dmix", "Dcomfort"] as const).map((label, i) => ({ label, make: async () => ({ candidate: { ...cand("B", [`d${i}`]), label } }) }));
    const r = await chooseRoute({ a: cand("A", ["a"]), requiredIds: [], judge: null, makeB: async () => ({ candidate: cand("B", ["b"]) }), makeMore: more });
    expect(r.log.generated).toMatchObject({ B: "ok", "D+": "ok", "D-": "ok", Dmix: "ok", Dcomfort: "ok" });
    expect(r.log.survivors).toHaveLength(4);
    expect(r.log.survivors).toContain("A");
    expect(r.log.dropped.filter((d) => d.reason === "not_top")).toHaveLength(2);
  });
  it("the same stops on a different line are not a duplicate", async () => {
    const r = await chooseRoute({ a: cand("A", ["a"], { km: 3 }), requiredIds: [], judge: null, makeMore: [{ label: "Dcomfort", make: async () => ({ candidate: { ...cand("B", ["a"], { km: 3.4 }), label: "Dcomfort" } }) }] });
    expect(r.log.dropped).toEqual([]);
    expect(r.all).toHaveLength(2);
  });
});
