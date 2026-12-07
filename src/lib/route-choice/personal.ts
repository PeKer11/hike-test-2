import type { RouteFeatures } from "@/lib/aligner/features";

import { FIXED_WEIGHTS } from "./ranker-fit";
import { FEATURE_NAMES, rankerFeatures } from "./ranker-features";
import type { Posterior } from "./ranker";

/** The personal offset's starting spread: small, so a few events move it little (§16.2). */
export const PRIOR_VAR = 0.25;
/** A preference shows as "learned" only after this many events. */
export const LEARNED_AFTER = 5;

/** F: a walk's features, or its stored ranker numbers (rankerFeatures). */
export interface TastePair<F = RouteFeatures> {
  winner: F;
  loser: F;
  weight: number;
}

/** What a walker did, with the walks involved (features only). */
export type TasteEvent<F = RouteFeatures> =
  | { kind: "other_option"; shown: F; other: F }
  | { kind: "thumb"; up: boolean; walk: F; runnerUp?: F }
  | { kind: "comfort_revert"; original: F; comfort: F }
  | { kind: "edit"; shown: F; edited: F }
  | { kind: "finished" | "dropped"; walk: F; runnerUp?: F };

/** §16.2 table: each signal is one pair, weighted by how clearly it says what the walker prefers. */
export function eventPairs<F>(e: TasteEvent<F>): TastePair<F>[] {
  switch (e.kind) {
    case "other_option":
      return [{ winner: e.other, loser: e.shown, weight: 1 }];
    case "comfort_revert":
      return [{ winner: e.original, loser: e.comfort, weight: 1 }];
    case "edit":
      return [{ winner: e.edited, loser: e.shown, weight: 0.7 }];
    case "thumb":
      if (!e.runnerUp) return [];
      return [e.up ? { winner: e.walk, loser: e.runnerUp, weight: 1 } : { winner: e.runnerUp, loser: e.walk, weight: 1 }];
    case "finished":
    case "dropped":
      if (!e.runnerUp) return [];
      return [e.kind === "finished" ? { winner: e.walk, loser: e.runnerUp, weight: 0.3 } : { winner: e.runnerUp, loser: e.walk, weight: 0.3 }];
  }
}

export const newPosterior = (dim: number): Posterior => ({ mean: new Array(dim).fill(0), var: new Array(dim).fill(PRIOR_VAR), n: 0 });

/**
 * One Bayesian online logistic step (Laplace, diagonal spread), O(features). Weights that are not learned (defects,
 * broken rules) keep no personal offset: taste never overrides what was asked.
 */
export function updatePosterior(p: Posterior, pair: TastePair, global: readonly number[]): Posterior {
  return updatePosteriorX(p, { winner: rankerFeatures(pair.winner), loser: rankerFeatures(pair.loser), weight: pair.weight }, global);
}

/** The same step on stored ranker numbers. */
export function updatePosteriorX(p: Posterior, pair: TastePair<number[]>, global: readonly number[]): Posterior {
  const { winner: xw, loser: xl } = pair;
  const d = xw.map((v, i) => v - xl[i]);
  const margin = d.reduce((s, x, i) => s + x * ((global[i] ?? 0) + p.mean[i]), 0);
  const prob = 1 / (1 + Math.exp(-margin));
  const mean = [...p.mean];
  const variance = [...p.var];
  d.forEach((x, i) => {
    if (x === 0 || FIXED_WEIGHTS.has(i)) return;
    const precision = 1 / variance[i] + pair.weight * prob * (1 - prob) * x * x;
    variance[i] = 1 / precision;
    mean[i] += (pair.weight * (1 - prob) * x) / precision;
  });
  return { mean, var: variance, n: p.n + 1 };
}

const WORDS: Record<string, [string, string]> = {
  logStops: ["more stops", "fewer stops"],
  km: ["longer walks", "shorter walks"],
  timeRatio: ["using all the time", "finishing early"],
  loop: ["loops", "one-way walks"],
  kindsDistinct: ["a mix of kinds", "one kind of place"],
  foodStops: ["food stops", "fewer food stops"],
  walkedBeforeShare: ["places you know", "new places"],
  interest: ["famous places", "lesser-known places"],
};
const words = (name: string, up: boolean): string | null => {
  if (name.startsWith("share_")) return `${up ? "more" : "fewer"} ${name.slice(6)} places`;
  return WORDS[name]?.[up ? 0 : 1] ?? null;
};
const WORDS_HE: Record<string, [string, string]> = {
  logStops: ["יותר עצירות", "פחות עצירות"],
  km: ["הליכות ארוכות יותר", "הליכות קצרות יותר"],
  timeRatio: ["לנצל את כל הזמן", "לסיים מוקדם"],
  loop: ["מסלולים מעגליים", "מסלולים בכיוון אחד"],
  kindsDistinct: ["שילוב של סוגי מקומות", "סוג מקום אחד"],
  foodStops: ["עצירות אוכל", "פחות עצירות אוכל"],
  walkedBeforeShare: ["מקומות שאתם מכירים", "מקומות חדשים"],
  interest: ["מקומות מפורסמים", "מקומות פחות מוכרים"],
};
const KINDS_HE: Record<string, string> = {
  landmark: "ציוני דרך", museum: "מוזיאונים", park: "פארקים", food: "מקומות אוכל", viewpoint: "תצפיות",
  religious: "מקומות דת", shopping: "קניות", entertainment: "בילוי", nature: "טבע",
};
const wordsHe = (name: string, up: boolean): string | null => {
  if (name.startsWith("share_")) return KINDS_HE[name.slice(6)] ? `${up ? "יותר" : "פחות"} ${KINDS_HE[name.slice(6)]}` : null;
  return WORDS_HE[name]?.[up ? 0 : 1] ?? null;
};

/** The three strongest learned preferences in plain words, for the "What the app learned" settings section. */
export function topLearned(p: Posterior): Array<{ feature: string; text: string; he: string }> {
  if (p.n < LEARNED_AFTER) return [];
  return p.mean
    .map((m, i) => ({ m, name: FEATURE_NAMES[i] }))
    .filter(({ m, name }) => Math.abs(m) > 0.05 && words(name, m > 0))
    .sort((a, b) => Math.abs(b.m) - Math.abs(a.m))
    .slice(0, 3)
    .map(({ m, name }) => ({ feature: name, text: words(name, m > 0)!, he: wordsHe(name, m > 0) ?? words(name, m > 0)! }));
}
