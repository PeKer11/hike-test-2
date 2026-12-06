import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { fitLexicographic, fitWeights, lexPick, linearScore, pickWith, stratifiedFolds, tally } from "@/lib/route-choice/ranker-fit";
import { FEATURE_NAMES } from "@/lib/route-choice/ranker-features";

import { feat, stop } from "../aligner/helpers";
import { FIT_OPTIONS, trainingPairs } from "../../scripts/ranker/data";

const walk = (n: number, km = 3) => feat(Array.from({ length: n }, (_, i) => stop(`p${i}`, ["park", "museum", "landmark"][i % 3])), { km });

describe("ranker fit", () => {
  it("learns that more stops win when every label says so", () => {
    const pairs = [1, 2, 3].map((n) => ({ a: walk(n), b: walk(n + 1), winner: 1 as const }));
    const w = fitWeights(pairs, { l2: 0.01, iters: 500, lr: 0.3 });
    expect(linearScore(w, walk(3))).toBeGreaterThan(linearScore(w, walk(2)));
    expect(pickWith((f) => linearScore(w, f), walk(1), walk(2))).toBe(1);
    expect(pickWith((f) => linearScore(w, f), walk(2), walk(2))).toBeNull();
  });

  it("is deterministic", () => {
    const pairs = [{ a: walk(1, 2), b: walk(2, 4), winner: 0 as const }];
    expect(fitWeights(pairs, { l2: 0.01, iters: 200, lr: 0.3 })).toEqual(fitWeights(pairs, { l2: 0.01, iters: 200, lr: 0.3 }));
  });

  it("lexicographic rule: first feature that differs decides", () => {
    const pairs = [{ a: walk(1, 2), b: walk(2, 2), winner: 1 as const }, { a: walk(2, 2), b: walk(1, 2), winner: 0 as const }];
    const rule = fitLexicographic(pairs);
    expect(lexPick(rule, walk(1), walk(3))).toBe(1);
    expect(lexPick(rule, walk(2), walk(2))).toBeNull();
  });

  it("folds are disjoint, cover everything and spread each axis", () => {
    const keys = Array.from({ length: 72 }, (_, i) => `axis${i % 7}`);
    const f = stratifiedFolds(keys, 6);
    expect(f).toHaveLength(72);
    for (let k = 0; k < 6; k += 1) expect(f.filter((x) => x === k).length).toBe(12);
    for (let a = 0; a < 7; a += 1) {
      const folds = f.filter((_, i) => keys[i] === `axis${a}`);
      expect(Math.max(...[0, 1, 2, 3, 4, 5].map((k) => folds.filter((x) => x === k).length))).toBeLessThanOrEqual(2);
    }
  });

  it("tally counts agree, disagree and no pick", () => {
    expect(tally([0, 1, null, 1], [0, 0, 1, 1])).toEqual({ agree: 2, disagree: 1, noPick: 1 });
  });

  it("the committed weights are what a fresh fit on all the data gives", () => {
    const file = JSON.parse(readFileSync("src/lib/route-choice/ranker-weights.v1.json", "utf8"));
    expect(file.features).toEqual(FEATURE_NAMES);
    const fresh = fitWeights(trainingPairs().all, FIT_OPTIONS).map((x) => Math.round(x * 1e4) / 1e4 || 0);
    expect(file.weights).toEqual(fresh);
  });
});
