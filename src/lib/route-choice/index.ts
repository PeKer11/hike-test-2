import { detectDefects, hasBrokenRule, type DefectCode } from "@/lib/aligner/detectors";
import type { RouteFeatures } from "@/lib/aligner/features";
import { handScore } from "@/lib/aligner/scorer";
import { JevBillingError } from "@/lib/llm/providers/jev";

import { disableJudgeToday } from "./flags";
import { judgeWithSwap, type RouteJudge } from "./judge";
import { requestSummary, summarize } from "./summary";

export type Label = "A" | "B" | "C";

/** One walk that already passed the same server check as build_walk. `payload` is whatever the caller needs to return it. */
export interface RouteCandidate<T> {
  label: Label;
  features: RouteFeatures;
  names: string[];
  payload: T;
}

export interface ChoiceLog {
  n: number;
  survivors: Label[];
  dropped: Array<{ label: Label; reason: string }>;
  permutation?: number[];
  judge?: string;
  winner: Label;
  fallbackUsed: "none" | "single" | "tie" | "judge_error" | "no_judge";
  probabilities?: Array<Record<string, number>>;
  costMicros: { judge: number };
  ms: { generate: number; judge: number };
}

export interface ChooseInput<T> {
  a: RouteCandidate<T>;
  /** Generators for the alternatives; each returns null when it has nothing valid. They run in parallel. */
  makeB?: () => Promise<RouteCandidate<T> | null>;
  makeC?: () => Promise<RouteCandidate<T> | null>;
  /** Pinned and asked stop ids that every surviving walk must keep. */
  requiredIds: string[];
  judge: RouteJudge | null;
  /** Skips the judge when its worst-case cost would not fit. */
  judgeFits?: () => boolean;
  deadlineMs?: number;
  judgeTimeoutMs?: number;
}

const withDeadline = <V>(p: Promise<V>, ms: number | undefined): Promise<V | null> =>
  ms ? Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]) : p;

/** Why a walk may not win, or null when it may: it breaks a hard rule, loses a required stop or runs over the asked time. */
export function disqualifier(c: RouteCandidate<unknown>, requiredIds: string[]): string | null {
  if (hasBrokenRule(c.features)) return "broken_rule";
  const ids = new Set(c.features.stops.map((s) => s.id));
  if (requiredIds.some((id) => !ids.has(id))) return "lost_required_stop";
  const asked = c.features.request.askedMin;
  if (asked && c.features.totalMin > asked * 1.05) return "over_time";
  return null;
}

const same = (a: RouteCandidate<unknown>, b: RouteCandidate<unknown>) => a.features.stops.map((s) => s.id).join() === b.features.stops.map((s) => s.id).join();

/**
 * A + B + C: drops walks that may not win, takes the only survivor without asking the judge, otherwise asks the judge
 * (both orders; a pick counts only when they agree). Judge down or tied: the hand scorer; scorer failure: A. Never throws.
 */
export async function chooseRoute<T>(input: ChooseInput<T>): Promise<{ winner: RouteCandidate<T>; log: ChoiceLog; all: RouteCandidate<T>[] }> {
  const t0 = Date.now();
  const { a } = input;
  const dropped: ChoiceLog["dropped"] = [];
  const settle = async (g?: () => Promise<RouteCandidate<T> | null>) => {
    if (!g) return null;
    try {
      return await withDeadline(g(), input.deadlineMs);
    } catch {
      return null;
    }
  };
  const [b, c] = await Promise.all([settle(input.makeB), settle(input.makeC)]);
  const generateMs = Date.now() - t0;

  const all: RouteCandidate<T>[] = [a];
  for (const x of [b, c]) {
    if (!x) continue;
    // A near-copy of an earlier walk adds nothing (same stops in the same order).
    if (all.some((y) => same(x, y))) dropped.push({ label: x.label, reason: "duplicate" });
    else all.push(x);
  }
  const survivors = all.filter((x) => {
    const why = disqualifier(x, input.requiredIds);
    if (why && x.label !== "A") dropped.push({ label: x.label, reason: why });
    return !why;
  });
  const base = { n: all.length, dropped, costMicros: { judge: 0 }, ms: { generate: generateMs, judge: 0 } };
  if (survivors.length === 0) return { winner: a, all, log: { ...base, survivors: [], winner: "A", fallbackUsed: "single" } };
  if (survivors.length === 1) return { winner: survivors[0], all, log: { ...base, survivors: survivors.map((s) => s.label), winner: survivors[0].label, fallbackUsed: "single" } };

  const flagsOf = (x: RouteCandidate<T>): DefectCode[] => detectDefects(x.features).map((d) => d.code);
  const byScore = (): RouteCandidate<T> => {
    try {
      return [...survivors].sort((p, q) => handScore(q.features, detectDefects(q.features)) - handScore(p.features, detectDefects(p.features)) || (p.label === "A" ? -1 : 1))[0];
    } catch {
      return a;
    }
  };
  const log = (winner: RouteCandidate<T>, extra: Partial<ChoiceLog>): { winner: RouteCandidate<T>; log: ChoiceLog; all: RouteCandidate<T>[] } => ({
    winner,
    all,
    log: { ...base, survivors: survivors.map((s) => s.label), winner: winner.label, fallbackUsed: "none", ...extra },
  });

  if (!input.judge || (input.judgeFits && !input.judgeFits())) return log(byScore(), { fallbackUsed: "no_judge" });
  const tJ = Date.now();
  try {
    const summaries = survivors.map((s) => summarize(s.label, s.features, s.names, flagsOf(s)));
    const ac = new AbortController();
    const timer = input.judgeTimeoutMs ? setTimeout(() => ac.abort(), input.judgeTimeoutMs) : undefined;
    let res;
    try {
      res = await judgeWithSwap(input.judge, summaries, requestSummary(a.features), { signal: ac.signal });
    } finally {
      if (timer) clearTimeout(timer);
    }
    const common = { judge: input.judge.name, permutation: res.permutation, probabilities: res.probabilities, costMicros: { judge: res.costMicros }, ms: { generate: generateMs, judge: Date.now() - tJ } };
    if (res.winner === null) return log(byScore(), { ...common, fallbackUsed: "tie" });
    return log(survivors[res.winner], common);
  } catch (err) {
    if (err instanceof JevBillingError) {
      disableJudgeToday();
      console.error("[route-choice] judge billing/credit error: judge off for the rest of the UTC day");
    }
    return log(byScore(), { judge: input.judge.name, fallbackUsed: "judge_error", ms: { generate: generateMs, judge: Date.now() - tJ } });
  }
}

/** One structured line per build; no names, no coordinates, no judge free text. */
export function logChoice(rulesVersion: string, log: ChoiceLog, extra: Record<string, unknown> = {}): void {
  console.info("[route-choice]", JSON.stringify({ rulesVersion, ...log, ...extra }));
}
