import type { DefectCode } from "@/lib/aligner/detectors";
import type { RouteFeatures } from "@/lib/aligner/features";
import { DEFECT_WEIGHTS } from "@/lib/aligner/scorer";

import { FEATURE_NAMES, rankerFeatures } from "./ranker-features";

/** One labelled comparison: which of two walks won. */
export interface LabelledPair {
  a: RouteFeatures;
  b: RouteFeatures;
  winner: 0 | 1;
  weight?: number;
}
export type Pick = 0 | 1 | null;

/** Scores closer than this are no pick (chance within about 1.3 points of even). Fixed before any fit. */
export const NO_PICK_MARGIN = 0.05;

export const linearScore = (w: readonly number[], f: RouteFeatures): number => rankerFeatures(f).reduce((s, x, i) => s + x * (w[i] ?? 0), 0);

export function pickWith(score: (f: RouteFeatures) => number, a: RouteFeatures, b: RouteFeatures): Pick {
  const d = score(a) - score(b);
  return Math.abs(d) < NO_PICK_MARGIN ? null : d > 0 ? 0 : 1;
}

/** A broken rule costs as much as the worst defect: such a walk is removed before scoring anyway. */
const BROKEN_RULE_WEIGHT = -10;

/**
 * Weights that are not learned (§16.2: taste never overrides what was asked): each defect keeps the hand scorer's
 * penalty, and a broken rule the largest one. Only the taste features are fitted.
 */
export const FIXED_WEIGHTS: ReadonlyMap<number, number> = new Map(
  FEATURE_NAMES.flatMap((name, i): Array<[number, number]> => {
    if (name === "brokenRules") return [[i, BROKEN_RULE_WEIGHT]];
    if (name.startsWith("defect_")) return [[i, -DEFECT_WEIGHTS[name.slice(7) as DefectCode]]];
    return [];
  }),
);

/**
 * Regularised logistic regression on feature differences (no intercept, so swapping the walks flips the chance):
 * P(a beats b) = sigmoid(w . (x_a - x_b)). Plain gradient descent from zero (the fixed weights stay as set): deterministic.
 */
export function fitWeights(pairs: LabelledPair[], opts: { l2: number; iters: number; lr: number }, fixed: ReadonlyMap<number, number> = FIXED_WEIGHTS): number[] {
  const rows = pairs.map((p) => {
    const [xa, xb] = [rankerFeatures(p.a), rankerFeatures(p.b)];
    return { d: xa.map((v, i) => (p.winner === 0 ? v - xb[i] : xb[i] - v)), w: p.weight ?? 1 };
  });
  const dim = rows[0]?.d.length ?? 0;
  const total = rows.reduce((s, r) => s + r.w, 0) || 1;
  const w = Array.from({ length: dim }, (_, i) => fixed.get(i) ?? 0);
  for (let it = 0; it < opts.iters; it += 1) {
    const g = w.map((x) => opts.l2 * x);
    for (const r of rows) {
      const m = r.d.reduce((s, x, i) => s + x * w[i], 0);
      const k = (r.w / total) / (1 + Math.exp(m));
      for (let i = 0; i < dim; i += 1) g[i] -= k * r.d[i];
    }
    for (let i = 0; i < dim; i += 1) if (!fixed.has(i)) w[i] -= opts.lr * g[i];
  }
  return w;
}

export type LexRule = Array<{ feature: number; sign: 1 | -1 }>;
const lexStep = (c: LexRule[number], xa: number[], xb: number[]): Pick => {
  const d = (xa[c.feature] - xb[c.feature]) * c.sign;
  return Math.abs(d) < 1e-9 ? null : d > 0 ? 0 : 1;
};

/** Greedy: the feature (and direction) that best separates the pairs no earlier feature decided, until none helps. */
export function fitLexicographic(pairs: LabelledPair[], maxSteps = 8): LexRule {
  const xs = pairs.map((p) => [rankerFeatures(p.a), rankerFeatures(p.b)]);
  const rule: LexRule = [];
  let open = pairs.map((_, i) => i);
  while (rule.length < maxSteps && open.length) {
    let best: { c: LexRule[number]; gain: number } | null = null;
    for (let feature = 0; feature < xs[0][0].length; feature += 1) {
      for (const sign of [1, -1] as const) {
        const c = { feature, sign };
        const gain = open.reduce((s, i) => {
          const p = lexStep(c, xs[i][0], xs[i][1]);
          return s + (p === null ? 0 : p === pairs[i].winner ? 1 : -1);
        }, 0);
        if (gain > (best?.gain ?? 0)) best = { c, gain };
      }
    }
    if (!best) break;
    rule.push(best.c);
    open = open.filter((i) => lexStep(best.c, xs[i][0], xs[i][1]) === null);
  }
  return rule;
}

export function lexPick(rule: LexRule, a: RouteFeatures, b: RouteFeatures): Pick {
  const [xa, xb] = [rankerFeatures(a), rankerFeatures(b)];
  for (const c of rule) {
    const p = lexStep(c, xa, xb);
    if (p !== null) return p;
  }
  return null;
}

/** Fold of each item: items with the same key are dealt round-robin, so every fold gets a share of every key. */
export function stratifiedFolds(keys: string[], k: number): number[] {
  const order = keys.map((key, i) => ({ key, i })).sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : x.i - y.i));
  const out = new Array<number>(keys.length);
  order.forEach(({ i }, n) => (out[i] = n % k));
  return out;
}

export function tally(picks: Pick[], truth: Array<0 | 1>): { agree: number; disagree: number; noPick: number } {
  const t = { agree: 0, disagree: 0, noPick: 0 };
  picks.forEach((p, i) => (p === null ? t.noPick++ : p === truth[i] ? t.agree++ : t.disagree++));
  return t;
}
