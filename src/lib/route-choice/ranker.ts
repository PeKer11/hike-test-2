import type { RouteFeatures } from "@/lib/aligner/features";

import { rankerFeatures } from "./ranker-features";
import weightsFile from "./ranker-weights.v1.json";

/** The global weights fitted offline (scripts/ranker/fit.ts). */
export const GLOBAL_WEIGHTS: readonly number[] = weightsFile.weights;
export const RANKER_VERSION = weightsFile.version;
/** Only walks this close to the best mean score may be drawn ("not always"); a clearly worse walk is never shown. */
export const RANKER_MARGIN = 0.5;
/** Live-only signals (Google ratings, never stored or learned) count at this fixed weight. */
export const LIVE_BONUS_WEIGHT = 0.5;
const DRAWS = 64;

/** A walker's personal offset from the global weights: a mean and a spread per weight, from n events. */
export interface Posterior {
  mean: number[];
  var: number[];
  n: number;
}
export interface RankerInput {
  features: RouteFeatures;
  /** Live-only signal, e.g. mean Google place score minus an average place. */
  bonus?: number;
}
export interface RankerResult {
  index: number;
  /** Mean scores, by input order. */
  scores: number[];
  /** Chance each walk had of being picked (for later position-bias correction). */
  propensity: number[];
}

const dot = (w: readonly number[], x: number[]) => x.reduce((s, v, i) => s + v * (w[i] ?? 0), 0);

/** Standard normal from two uniforms (Box-Muller). */
const gauss = (rand: () => number) => Math.sqrt(-2 * Math.log(1 - rand() * 0.999999)) * Math.cos(2 * Math.PI * rand());

/**
 * Scores the walks and picks one. With a personal spread, draws the walker's weights from it (Thompson sampling) but only
 * among walks within RANKER_MARGIN of the best mean score. Pure apart from `rand`.
 */
export function rankerPick(walks: RankerInput[], opts: { weights: readonly number[]; posterior?: Posterior; rand?: () => number }): RankerResult {
  const xs = walks.map((w) => rankerFeatures(w.features));
  const mean = opts.weights.map((w, i) => w + (opts.posterior?.mean[i] ?? 0));
  const bonus = walks.map((w) => LIVE_BONUS_WEIGHT * (w.bonus ?? 0));
  const scores = xs.map((x, i) => dot(mean, x) + bonus[i]);
  const top = Math.max(...scores);
  const eligible = scores.map((s, i) => (s >= top - RANKER_MARGIN ? i : -1)).filter((i) => i >= 0);
  const best = scores.indexOf(top);
  const sd = opts.posterior?.var.map((v) => Math.sqrt(Math.max(0, v)));
  if (!sd || !sd.some((s) => s > 0) || eligible.length < 2) return { index: best, scores, propensity: scores.map((_, i) => (i === best ? 1 : 0)) };

  const rand = opts.rand ?? Math.random;
  const counts = new Array<number>(walks.length).fill(0);
  let first = -1;
  for (let d = 0; d < DRAWS; d += 1) {
    const w = mean.map((m, i) => m + sd[i] * gauss(rand));
    const pick = eligible.reduce((a, b) => (dot(w, xs[b]) + bonus[b] > dot(w, xs[a]) + bonus[a] ? b : a));
    counts[pick] += 1;
    if (first < 0) first = pick;
  }
  return { index: first, scores, propensity: counts.map((c) => c / DRAWS) };
}
