import type { Bucket } from "./pairs";

/** One judged pair-condition. Candidate 0 is the clean side (`a`); for T and Z there is no right answer. */
export interface Outcome {
  pairId: string;
  bucket: Bucket;
  /** Whether the detectors' flags were shown: H and S1 run both ways, S2/T/Z once ("none"). */
  flags: "on" | "off" | "none";
  truth: "a" | "none";
  /** Candidate index the judge's decision rule picked, or null for a tie. */
  winner: number | null;
  /** The label ("X" | "Y" | "tie") the judge gave in each of the two calls, with the order call 1 saw. Absent for baselines. */
  labels?: [string, string];
  permutation?: number[];
  costMicros: number;
  /** Latency per call in ms. */
  ms: number[];
}

/** Wilson score interval for k of n (95% by default). */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export interface Stats {
  n: number;
  correct: number;
  wrong: number;
  tie: number;
  /** Pairs where the rule picked a side (right or wrong). */
  decisive: number;
  correctRate: number;
  correctCI: [number, number];
}

const stats = (os: Outcome[]): Stats => {
  const injected = os.filter((o) => o.truth === "a");
  const correct = injected.filter((o) => o.winner === 0).length;
  const wrong = injected.filter((o) => o.winner === 1).length;
  const decisive = os.filter((o) => o.winner !== null).length;
  const n = os.length;
  return { n, correct, wrong, tie: n - decisive, decisive, correctRate: n ? correct / n : 0, correctCI: wilson(correct, n) };
};

/** The candidate each call picked (null for a tie): labels mapped back through the permutation (call 2 is reversed). */
export function callPicks(o: Outcome): [number | null, number | null] {
  if (!o.labels || !o.permutation) return [o.winner, o.winner];
  const perm = o.permutation;
  const pick = (label: string, call: number): number | null => {
    const order = call === 0 ? perm : [...perm].reverse();
    const pos = ["X", "Y"].indexOf(label);
    return pos < 0 ? null : order[pos] ?? null;
  };
  return [pick(o.labels[0], 0), pick(o.labels[1], 1)];
}

/** Among pairs where at least one call was decisive: how often both calls named the same walk. */
export function swapConsistency(os: Outcome[]): { n: number; consistent: number; rate: number; ci: [number, number] } {
  const withPick = os.filter((o) => callPicks(o).some((p) => p !== null));
  const consistent = withPick.filter((o) => {
    const [p, q] = callPicks(o);
    return p !== null && p === q;
  }).length;
  return { n: withPick.length, consistent, rate: withPick.length ? consistent / withPick.length : 1, ci: wilson(consistent, withPick.length) };
}

/** On identical twins any pick is position bias: |share of calls picking X - share picking Y| in points, over all calls. Null without Z outcomes. */
export function positionBias(z: Outcome[]): number | null {
  const calls = z.flatMap((o) => o.labels ?? []);
  if (calls.length === 0) return null;
  return (Math.abs(calls.filter((l) => l === "X").length - calls.filter((l) => l === "Y").length) / calls.length) * 100;
}

/** Nearest-rank percentile. */
export function percentile(xs: number[], p: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

export interface Report {
  cells: Record<string, Stats>;
  swap: ReturnType<typeof swapConsistency>;
  /** Points, or null without Z outcomes. */
  positionBiasZ: number | null;
  /** Share of T pairs where the judge picked a side (reported only). */
  decisiveRateT: number | null;
  /** S2 correct rate minus the hand scorer's, when given. */
  s2VsHand: number | null;
  usdPerCall: number;
  p50Ms: number | null;
  p95Ms: number | null;
}

const key = (o: Outcome) => `${o.bucket}/${o.flags}`;

/** `handS2` is the hand scorer's correct rate on S2 (from the same pairs), for the comparison line. */
export function buildReport(os: Outcome[], handS2?: number): Report {
  const cells: Record<string, Stats> = {};
  for (const k of [...new Set(os.map(key))].sort()) cells[k] = stats(os.filter((o) => key(o) === k));
  const t = os.filter((o) => o.bucket === "T");
  const calls = os.reduce((a, o) => a + o.ms.length, 0);
  const ms = os.flatMap((o) => o.ms);
  const s2 = os.filter((o) => o.bucket === "S2");
  return {
    cells,
    swap: swapConsistency(os.filter((o) => o.bucket !== "Z")),
    positionBiasZ: positionBias(os.filter((o) => o.bucket === "Z")),
    decisiveRateT: t.length ? t.filter((o) => o.winner !== null).length / t.length : null,
    s2VsHand: handS2 !== undefined && s2.length ? stats(s2).correctRate - handS2 : null,
    usdPerCall: calls ? os.reduce((a, o) => a + o.costMicros, 0) / calls / 1e6 : 0,
    p50Ms: percentile(ms, 50),
    p95Ms: percentile(ms, 95),
  };
}

export type GateStatus = "pass" | "fail" | "inconclusive";
export interface Gates {
  g1: { status: GateStatus; wrongOnH: number; correct: number; n: number };
  g2: { status: GateStatus; correct: number; wrong: number; n: number; ci: [number, number] };
  g3: { status: GateStatus; rate: number; n: number };
  g4: { status: GateStatus; points: number | null };
  overall: GateStatus;
}

/**
 * The pre-registered gates. G1 (floor): flags on, H+S1: 0 wrong on H and >= 95% correct. G2 (competence): flags off,
 * H+S1 plus S2 (37 pairs): <= 1 wrong and >= 85% correct passes; 70-85% is inconclusive ("add pairs"); below 70% or
 * more than 1 wrong fails. G3: swap consistency >= 85% on those pairs. G4: position bias on Z <= 10 points.
 */
export function evaluateGates(os: Outcome[]): Gates {
  const g1set = os.filter((o) => o.flags === "on" && (o.bucket === "H" || o.bucket === "S1"));
  const g1 = stats(g1set);
  const wrongOnH = g1set.filter((o) => o.bucket === "H" && o.winner === 1).length;
  const g1Status: GateStatus = g1.n > 0 && wrongOnH === 0 && g1.correctRate >= 0.95 ? "pass" : "fail";

  const g2set = os.filter((o) => (o.flags === "off" && (o.bucket === "H" || o.bucket === "S1")) || o.bucket === "S2");
  const g2 = stats(g2set);
  const g2Status: GateStatus = g2.n === 0 || g2.wrong > 1 || g2.correctRate < 0.7 ? "fail" : g2.correctRate >= 0.85 ? "pass" : "inconclusive";

  const swap = swapConsistency(g2set);
  const g3Status: GateStatus = swap.n > 0 && swap.rate >= 0.85 ? "pass" : "fail";

  const bias = positionBias(os.filter((o) => o.bucket === "Z"));
  const g4Status: GateStatus = bias !== null && bias <= 10 ? "pass" : "fail";

  const all = [g1Status, g2Status, g3Status, g4Status];
  return {
    g1: { status: g1Status, wrongOnH, correct: g1.correct, n: g1.n },
    g2: { status: g2Status, correct: g2.correct, wrong: g2.wrong, n: g2.n, ci: g2.correctCI },
    g3: { status: g3Status, rate: swap.rate, n: swap.n },
    g4: { status: g4Status, points: bias },
    overall: all.includes("fail") ? "fail" : all.includes("inconclusive") ? "inconclusive" : "pass",
  };
}

/** A markdown table of the cells for stdout. */
export function reportTable(name: string, r: Report): string {
  const rows = Object.entries(r.cells).map(([k, s]) => `| ${k} | ${s.n} | ${s.correct} | ${s.wrong} | ${s.tie} | ${(s.correctRate * 100).toFixed(0)}% (${(s.correctCI[0] * 100).toFixed(0)}-${(s.correctCI[1] * 100).toFixed(0)}) |`);
  return [
    `### ${name}`,
    "| cell | n | correct | wrong | tie | correct % (95% CI) |",
    "|---|---|---|---|---|---|",
    ...rows,
    `swap consistency ${(r.swap.rate * 100).toFixed(0)}% of ${r.swap.n}; position bias on Z ${r.positionBiasZ === null ? "n/a" : `${r.positionBiasZ.toFixed(0)} pts`}; decisive on T ${r.decisiveRateT === null ? "n/a" : `${(r.decisiveRateT * 100).toFixed(0)}%`}; S2 vs hand ${r.s2VsHand === null ? "n/a" : `${(r.s2VsHand * 100).toFixed(0)} pts`}; $/call ${r.usdPerCall.toFixed(5)}; p50 ${r.p50Ms ?? "n/a"} ms, p95 ${r.p95Ms ?? "n/a"} ms`,
  ].join("\n");
}
