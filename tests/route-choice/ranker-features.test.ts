import { describe, expect, it } from "vitest";

import { FEATURE_NAMES, osmInterest, rankerFeatures } from "@/lib/route-choice/ranker-features";

import { feat, stop } from "../aligner/helpers";

const vec = (f: Parameters<typeof rankerFeatures>[0]) => Object.fromEntries(rankerFeatures(f).map((v, i) => [FEATURE_NAMES[i], v]));

describe("osmInterest", () => {
  it("0 for an untagged place, up to 1 for a famous one", () => {
    expect(osmInterest(undefined)).toBe(0);
    expect(osmInterest({ amenity: "cafe" })).toBe(0);
    expect(osmInterest({ tourism: "attraction" })).toBeGreaterThan(0);
    expect(osmInterest({ wikidata: "Q1" })).toBeGreaterThan(osmInterest({ tourism: "artwork" }));
    const all = osmInterest({ wikidata: "Q1", wikipedia: "en:X", heritage: "2", historic: "monument", tourism: "viewpoint" });
    expect(all).toBe(1);
    expect(osmInterest({ tourism: "hotel" })).toBe(0);
  });
});

describe("rankerFeatures", () => {
  it("one number per name, all finite", () => {
    const v = rankerFeatures(feat([], { totalMin: 0, km: 0 }));
    expect(v).toHaveLength(FEATURE_NAMES.length);
    expect(v.every(Number.isFinite)).toBe(true);
    expect(FEATURE_NAMES.length).toBeGreaterThanOrEqual(25);
  });

  it("counts, kinds, food, votes, visits and detours", () => {
    const f = feat(
      [stop("a", "food", { detourMin: 6, vote: 1 }), stop("b", "food", { detourMin: 2 }), stop("c", "park", { visited: true, interest: 0.5 }), stop("d", "museum", { vote: -1 })],
      { totalMin: 90, km: 4, repeatedKm: 0.2, endGapM: 300, backWayM: 120, backWayShare: 0.03, privateM: 40 },
      { askedMin: 60 },
    );
    const v = vec(f);
    expect(v.logStops).toBeCloseTo(Math.log(5));
    expect(v.km).toBe(4);
    expect(v.timeRatio).toBeCloseTo(1.5);
    expect(v.loop).toBe(0);
    expect(v.endGapKm).toBeCloseTo(0.3);
    expect(v.repeatedKm).toBeCloseTo(0.2);
    expect(v.backWayShare).toBeCloseTo(0.03);
    expect(v.privateKm).toBeCloseTo(0.04);
    expect(v.share_food).toBeCloseTo(0.5);
    expect(v.share_park).toBeCloseTo(0.25);
    expect(v.share_landmark).toBe(0);
    expect(v.kindsDistinct).toBe(3);
    expect(v.foodStops).toBe(2);
    expect(v.mealDoubling).toBe(1);
    expect(v.detourHours).toBeCloseTo(8 / 60);
    expect(v.maxDetourHours).toBeCloseTo(6 / 60);
    expect(v.meanVote).toBe(0);
    expect(v.walkedBeforeShare).toBeCloseTo(0.25);
    expect(v.interest).toBeCloseTo(0.125);
    expect(v.defect_disliked_place).toBeCloseTo(0.5);
    expect(v.defect_time_overshoot).toBeGreaterThan(0);
  });

  it("unknown back-ways and no ask are neutral, a closed loop is a loop, broken rules count", () => {
    const v = vec(feat([stop("a")], { endGapM: 20, rules: [{ rule: "loop", status: "not_met" }] }));
    expect(v.backWayShare).toBe(0);
    expect(v.timeRatio).toBe(1);
    expect(v.loop).toBe(1);
    expect(v.brokenRules).toBe(1);
  });

  it("holds no names, coordinates or Google values", () => {
    expect(FEATURE_NAMES.join(" ")).not.toMatch(/rating|name|lat|lng|google/i);
  });
});

describe("rankerFeatures and lodging", () => {
  it("somewhere to sleep is not a visit: no stop, no kind", () => {
    const v = vec(feat([stop("a", "park"), stop("h", "other", { lodging: true })]));
    expect(v.logStops).toBeCloseTo(Math.log(2));
    expect(v.kindsDistinct).toBe(1);
    expect(v.share_park).toBe(1);
  });
});
