import { describe, expect, it } from "vitest";

import { chooseRoute } from "@/lib/route-choice";
import { routeChoiceFlags } from "@/lib/route-choice/flags";
import { GLOBAL_WEIGHTS, RANKER_MARGIN, rankerPick, type Posterior } from "@/lib/route-choice/ranker";

import { feat, stop } from "../aligner/helpers";
import { cand } from "./helpers";

const walk = (n: number) => feat(Array.from({ length: n }, (_, i) => stop(`p${i}`, ["park", "museum", "landmark"][i % 3])), { km: 2, totalMin: 55 }, { askedMin: 60 });
/** A fixed stream of numbers in (0, 1). */
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

describe("ranker flag", () => {
  it("off unless ROUTE_RANKER says shadow or on", () => {
    expect(routeChoiceFlags({}).ranker).toBe("off");
    expect(routeChoiceFlags({ ROUTE_RANKER: "shadow" }).ranker).toBe("shadow");
    expect(routeChoiceFlags({ ROUTE_RANKER: "on" }).ranker).toBe("on");
    expect(routeChoiceFlags({ ROUTE_RANKER: "yes" }).ranker).toBe("off");
  });
});

describe("rankerPick", () => {
  it("without a personal spread it is the top score, shown for sure", () => {
    const r = rankerPick([{ features: walk(1) }, { features: walk(3) }], { weights: GLOBAL_WEIGHTS });
    expect(r.index).toBe(1);
    expect(r.scores[1]).toBeGreaterThan(r.scores[0]);
    expect(r.propensity).toEqual([0, 1]);
  });

  it("a live bonus counts at its fixed weight", () => {
    const r = rankerPick([{ features: walk(2), bonus: 5 }, { features: walk(2) }], { weights: GLOBAL_WEIGHTS });
    expect(r.index).toBe(0);
  });

  it("with a spread, a close second is sometimes shown, a clearly worse walk never", () => {
    const n = GLOBAL_WEIGHTS.length;
    const wide: Posterior = { mean: new Array(n).fill(0), var: new Array(n).fill(4), n: 10 };
    const close = [{ features: walk(3) }, { features: { ...walk(3), km: 2.5 } }, { features: { ...walk(3), rules: [{ rule: "time", status: "not_met" }] } }];
    const mean = rankerPick(close, { weights: GLOBAL_WEIGHTS }).scores;
    expect(mean[0] - mean[1]).toBeLessThan(RANKER_MARGIN);
    const picks = new Set<number>();
    let rand = 0.123;
    const next = () => (rand = (rand * 9301 + 0.49297) % 1);
    for (let i = 0; i < 40; i += 1) picks.add(rankerPick(close, { weights: GLOBAL_WEIGHTS, posterior: wide, rand: next }).index);
    expect(picks.has(0) && picks.has(1)).toBe(true);
    expect(picks.has(2)).toBe(false);
    const r = rankerPick(close, { weights: GLOBAL_WEIGHTS, posterior: wide, rand: seq(0.3, 0.7, 0.1, 0.9) });
    expect(r.propensity[2]).toBe(0);
    expect(r.propensity[0] + r.propensity[1]).toBeCloseTo(1);
  });
});

describe("chooseRoute with the ranker", () => {
  const input = (mode: "shadow" | "on") => ({
    a: cand("A", ["a"]),
    requiredIds: [],
    judge: null,
    makeB: async () => ({ candidate: cand("B", ["b1", "b2", "b3"]) }),
    ranker: { mode, pick: (xs: Array<{ features: ReturnType<typeof walk> }>) => rankerPick(xs, { weights: GLOBAL_WEIGHTS }) },
  });
  it("shadow: logged next to the hand pick, the hand scorer still decides", async () => {
    const r = await chooseRoute(input("shadow"));
    expect(r.log.rankerPick).toBe("B");
    expect(r.log.rankerScores).toHaveLength(2);
    expect(r.log.propensity).toEqual([0, 1]);
    expect(r.winner.label).toBe(r.log.handPick);
  });
  it("on: replaces the hand scorer", async () => {
    const r = await chooseRoute(input("on"));
    expect(r.winner.label).toBe("B");
  });
});
