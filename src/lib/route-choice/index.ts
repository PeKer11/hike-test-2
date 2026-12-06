import { detectDefects, hasBrokenRule, type DefectCode } from "@/lib/aligner/detectors";
import type { RouteFeatures } from "@/lib/aligner/features";
import { handScore } from "@/lib/aligner/scorer";

import { isBillingError } from "./billing";
import { disableBestOfNToday, disableJudgeToday } from "./flags";
import { judgeWithSwap, type RouteJudge } from "./judge";
import type { RankerInput, RankerResult } from "./ranker";
import { requestSummary, summarize } from "./summary";

export type Label = "A" | "B" | "C" | "D+" | "D-" | "Dmix" | "Dcomfort";
/** Most walks compared at once (§16.4): A plus the best others by the hand scorer. */
const MAX_WALKS = 4;

/** One walk that already passed the same server check as build_walk. `payload` is whatever the caller needs to return it. */
export interface RouteCandidate<T> {
  label: Label;
  features: RouteFeatures;
  names: string[];
  payload: T;
}

/** What a generator of an alternative returns: the walk, or why there is none. */
export type Generated<T> = { candidate: RouteCandidate<T> } | { skip: string };

export interface ChoiceLog {
  n: number;
  /** "ok" or the skip reason, per alternative that was tried. */
  generated: Partial<Record<Exclude<Label, "A">, string>>;
  survivors: Label[];
  dropped: Array<{ label: Label; reason: string }>;
  permutation?: number[];
  judge?: string;
  winner: Label;
  /** What the hand scorer picks, to compare the judge with. */
  handPick: Label;
  /** The personal scorer's pick, its mean scores and each survivor's chance of being picked (survivor order). */
  rankerPick?: Label;
  rankerScores?: number[];
  propensity?: number[];
  fallbackUsed: "none" | "single" | "tie" | "judge_error" | "no_judge";
  probabilities?: Array<Record<string, number>>;
  /** What the judge itself said, before any fallback; rule ids only, never its prose. */
  judgeWinner?: Label | "tie";
  judgeConfidence?: number;
  judgeViolations?: Partial<Record<Label, string[]>>;
  costMicros: { judge: number };
  ms: { generate: number; judge: number };
}

export interface ChooseInput<T> {
  a: RouteCandidate<T>;
  /** Generators for the alternatives. They run in parallel. */
  makeB?: () => Promise<Generated<T>>;
  makeC?: () => Promise<Generated<T>>;
  /** More alternatives (the free D generators), tried in parallel with B and C. */
  makeMore?: Array<{ label: Exclude<Label, "A" | "B" | "C">; make: () => Promise<Generated<T>> }>;
  /** Pinned and asked stop ids that every surviving walk must keep. */
  requiredIds: string[];
  /** Adds measured facts to the walks' features before any of them is judged. */
  enrich?: (all: RouteCandidate<T>[]) => Promise<void>;
  judge: RouteJudge | null;
  /** Skips the judge when its worst-case cost would not fit. */
  judgeFits?: () => boolean;
  deadlineMs?: number;
  judgeTimeoutMs?: number;
  /** Summary format the judge sees (default 1). */
  summaryVersion?: 1 | 2;
  /** The personal scorer: logged in shadow, replaces the hand scorer when on. */
  ranker?: { mode: "shadow" | "on"; pick: (walks: RankerInput[]) => RankerResult; bonus?: (c: RouteCandidate<T>) => number };
}

const withDeadline = <V>(p: Promise<V>, ms: number | undefined): Promise<V | null> =>
  ms ? Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]) : p;

/** Why a walk may not win, or null when it may: it breaks a hard rule, loses a required stop or runs over the asked time. */
export function disqualifier(c: RouteCandidate<unknown>, requiredIds: string[]): string | null {
  if (hasBrokenRule(c.features)) return "broken_rule";
  if ((c.features.privateM ?? 0) >= 30) return "private_way";
  const ids = new Set(c.features.stops.map((s) => s.id));
  if (requiredIds.some((id) => !ids.has(id))) return "lost_required_stop";
  const asked = c.features.request.askedMin;
  if (asked && c.features.totalMin > asked * 1.05) return "over_time";
  return null;
}

// Same stops in the same order on (about) the same line; Dcomfort keeps the stops but walks other streets.
const same = (a: RouteCandidate<unknown>, b: RouteCandidate<unknown>) => a.features.stops.map((s) => s.id).join() === b.features.stops.map((s) => s.id).join() && Math.abs(a.features.km - b.features.km) < 0.05;

/**
 * A + B + C: drops walks that may not win, takes the only survivor without asking the judge, otherwise asks the judge
 * (both orders; a pick counts only when they agree). Judge down or tied: the hand scorer; scorer failure: A. Never throws.
 */
export async function chooseRoute<T>(input: ChooseInput<T>): Promise<{ winner: RouteCandidate<T>; log: ChoiceLog; all: RouteCandidate<T>[] }> {
  const t0 = Date.now();
  const { a } = input;
  const dropped: ChoiceLog["dropped"] = [];
  const generated: ChoiceLog["generated"] = {};
  let billingStop = false;
  // Credit or quota ran out on a paid call (B or the judge): nothing more is bought today.
  const stopOnBilling = (err: unknown) => {
    if (billingStop || !isBillingError(err)) return;
    billingStop = true;
    disableJudgeToday();
    disableBestOfNToday();
    console.error("[route-choice] billing/credit error: judge and best-of-N off for the rest of the UTC day");
  };
  const settle = async (label: Exclude<Label, "A">, g?: () => Promise<Generated<T>>) => {
    if (!g) return null;
    let out: Generated<T>;
    try {
      const p = g();
      // Attached to the call itself, so an error that arrives after the deadline still stops the spending.
      if (label === "B") p.catch(stopOnBilling);
      out = (await withDeadline(p, input.deadlineMs)) ?? { skip: "deadline" };
    } catch (err) {
      out = { skip: `threw:${(err as Error | null)?.name ?? "Error"}` };
    }
    generated[label] = "skip" in out ? out.skip : "ok";
    return "skip" in out ? null : out.candidate;
  };
  const others = await Promise.all([settle("B", input.makeB), settle("C", input.makeC), ...(input.makeMore ?? []).map((m) => settle(m.label, m.make))]);
  const generateMs = Date.now() - t0;

  const all: RouteCandidate<T>[] = [a];
  for (const x of others) {
    if (!x) continue;
    // A near-copy of an earlier walk adds nothing (same stops in the same order).
    if (all.some((y) => same(x, y))) dropped.push({ label: x.label, reason: "duplicate" });
    else all.push(x);
  }
  await input.enrich?.(all).catch(() => undefined);
  let survivors = all.filter((x) => {
    const why = disqualifier(x, input.requiredIds);
    if (why && x.label !== "A") dropped.push({ label: x.label, reason: why });
    return !why;
  });
  if (survivors.length > MAX_WALKS) {
    const hand = (x: RouteCandidate<T>) => handScore(x.features, detectDefects(x.features));
    const keep = new Set([...survivors].sort((p, q) => (q.label === "A" ? 1 : 0) - (p.label === "A" ? 1 : 0) || hand(q) - hand(p)).slice(0, MAX_WALKS));
    for (const x of survivors) if (!keep.has(x)) dropped.push({ label: x.label, reason: "not_top" });
    survivors = survivors.filter((x) => keep.has(x));
  }
  const base = { n: all.length, generated, dropped, costMicros: { judge: 0 }, ms: { generate: generateMs, judge: 0 } };
  if (survivors.length === 0) return { winner: a, all, log: { ...base, survivors: [], winner: "A", handPick: "A", fallbackUsed: "single" } };
  if (survivors.length === 1) return { winner: survivors[0], all, log: { ...base, survivors: survivors.map((s) => s.label), winner: survivors[0].label, handPick: survivors[0].label, fallbackUsed: "single" } };

  const flagsOf = (x: RouteCandidate<T>): DefectCode[] => detectDefects(x.features).map((d) => d.code);
  let ranked: RankerResult | null = null;
  try {
    ranked = input.ranker?.pick(survivors.map((s) => ({ features: s.features, bonus: input.ranker?.bonus?.(s) }))) ?? null;
  } catch {
    ranked = null;
  }
  const rankerLog = ranked ? { rankerPick: survivors[ranked.index].label, rankerScores: ranked.scores.map((s) => Math.round(s * 1000) / 1000), propensity: ranked.propensity } : {};
  const byHand = (): RouteCandidate<T> => {
    try {
      return [...survivors].sort((p, q) => handScore(q.features, detectDefects(q.features)) - handScore(p.features, detectDefects(p.features)) || (p.label === "A" ? -1 : 1))[0];
    } catch {
      return a;
    }
  };
  const byScore = (): RouteCandidate<T> => (ranked && input.ranker?.mode === "on" ? survivors[ranked.index] : byHand());
  const handPick = byHand().label;
  const log = (winner: RouteCandidate<T>, extra: Partial<ChoiceLog>): { winner: RouteCandidate<T>; log: ChoiceLog; all: RouteCandidate<T>[] } => ({
    winner,
    all,
    log: { ...base, survivors: survivors.map((s) => s.label), winner: winner.label, handPick, ...rankerLog, fallbackUsed: "none", ...extra },
  });

  if (!input.judge || billingStop || (input.judgeFits && !input.judgeFits())) return log(byScore(), { fallbackUsed: "no_judge" });
  const tJ = Date.now();
  try {
    const format = { version: input.summaryVersion ?? 1 };
    const summaries = survivors.map((s) => summarize(s.label, s.features, s.names, flagsOf(s), format));
    const ac = new AbortController();
    const timer = input.judgeTimeoutMs ? setTimeout(() => ac.abort(), input.judgeTimeoutMs) : undefined;
    let res;
    try {
      res = await judgeWithSwap(input.judge, summaries, requestSummary(a.features, format), { signal: ac.signal });
    } finally {
      if (timer) clearTimeout(timer);
    }
    const judged = {
      judgeWinner: res.winner === null ? ("tie" as const) : survivors[res.winner].label,
      ...(res.confidence !== undefined ? { judgeConfidence: res.confidence } : {}),
      ...(res.violations ? { judgeViolations: Object.fromEntries(res.violations.map((v, i) => [survivors[i].label, v])) } : {}),
    };
    const common = { ...judged, judge: input.judge.name, permutation: res.permutation, probabilities: res.probabilities, costMicros: { judge: res.costMicros }, ms: { generate: generateMs, judge: Date.now() - tJ } };
    if (res.winner === null) return log(byScore(), { ...common, fallbackUsed: "tie" });
    return log(survivors[res.winner], common);
  } catch (err) {
    stopOnBilling(err);
    return log(byScore(), { judge: input.judge.name, fallbackUsed: "judge_error", ms: { generate: generateMs, judge: Date.now() - tJ } });
  }
}

/** One structured line per build; no names, no coordinates, no judge free text. */
export function logChoice(rulesVersion: string, log: ChoiceLog, extra: Record<string, unknown> = {}): void {
  console.info("[route-choice]", JSON.stringify({ rulesVersion, ...log, ...extra }));
}
