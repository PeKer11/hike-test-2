import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { detectDefects } from "@/lib/aligner/detectors";
import { handScore } from "@/lib/aligner/scorer";
import { ownerRulesBlock } from "@/lib/ai-builder/owner-rules";
import { createJevClient, estimateJevMicros, JevCapError, type JevClient } from "@/lib/llm/providers/jev";
import type { ProviderCall } from "@/lib/llm/types";
import { buildReport, evaluateGates, reportTable, type Outcome } from "@/lib/route-choice/bench/metrics";
import type { BenchPair } from "@/lib/route-choice/bench/pairs";
import { isBillingError } from "@/lib/route-choice/billing";
import { agreeBoth, DELTA, decideB } from "@/lib/route-choice/decide";
import type { JudgeAnswer, RouteJudge } from "@/lib/route-choice/judge";
import { jevJudge, type JevFormat } from "@/lib/route-choice/judge-jev";
import { llmJudge } from "@/lib/route-choice/judge-llm";
import { requestSummary, summarize } from "@/lib/route-choice/summary";

import { SpendTracker } from "./jev-experiment-helpers";

export const BENCH_DIR = "tests/llm-eval/judge-bench";
export const PAIRS_FILE = `${BENCH_DIR}/pairs.v1.jsonl`;
export const CACHE_DIR = `${BENCH_DIR}/cache`;

/** Phase-1 caps, USD. The run refuses a larger JUDGE_BENCH_CAP_USD. */
export const MAX_CAP_USD = 2.5;
export const JEV_SUBCAP_USD = 0.75;
export const HAIKU_SUBCAP_USD = 1.75;
/** Pessimistic Haiku price until the real one is verified: $1 / $5 per 1M tokens (= micro-USD per token). */
export const HAIKU_PRICE: [number, number] = [1, 5];
const HAIKU_EXPECTED_OUT_TOK = 150;
const HAIKU_MAX_OUT_TOK = 600;

export type JudgeId = "jev-j0" | "jev-j1" | "jev-j2" | "haiku";
export const ALL_JUDGES: JudgeId[] = ["jev-j0", "jev-j1", "jev-j2", "haiku"];

export interface Condition {
  /** Index of the pair in the file; decides which order is asked first (even: as stored, odd: swapped). */
  index: number;
  pair: BenchPair;
  flags: Outcome["flags"];
}

export const loadPairs = (path = PAIRS_FILE): BenchPair[] =>
  readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as BenchPair);

/** H and S1 run with the detectors' flags shown and hidden; S2, T and Z once. 82 conditions for the 55 pairs. */
export function conditions(pairs: BenchPair[]): Condition[] {
  return pairs.flatMap((pair, index): Condition[] =>
    pair.bucket === "H" || pair.bucket === "S1" ? [{ index, pair, flags: "on" }, { index, pair, flags: "off" }] : [{ index, pair, flags: "none" }],
  );
}

export interface BenchJudge {
  id: JudgeId;
  /** Cache file name part and key part. */
  format: string;
  model: string;
  promptVersion: string;
  summaryVersion: 1 | 2;
  kind: "jev" | "llm";
  group: "jev" | "haiku";
  judge: RouteJudge;
}

export interface JudgeDeps {
  jev?: JevClient;
  call?: ProviderCall;
  haikuModel?: string;
}

export function benchJudge(id: JudgeId, deps: JudgeDeps): BenchJudge {
  if (id === "haiku") {
    const model = deps.haikuModel ?? "claude-haiku-5-5";
    if (!deps.call) throw new Error("haiku needs a ProviderCall");
    return { id, format: "llm", model, promptVersion: "v1", summaryVersion: 2, kind: "llm", group: "haiku", judge: llmJudge(deps.call, { model, name: "haiku", costOf: (i, o) => Math.ceil(i * HAIKU_PRICE[0] + o * HAIKU_PRICE[1]) }) };
  }
  if (!deps.jev) throw new Error("jev needs a JevClient");
  const format = id.slice(4) as JevFormat;
  return { id, format, model: "jev", promptVersion: "v1", summaryVersion: format === "j0" ? 1 : 2, kind: "jev", group: "jev", judge: jevJudge(deps.jev, { format }) };
}

export const cacheKey = (bj: Pick<BenchJudge, "id" | "format" | "model" | "promptVersion">, c: Condition, call: 0 | 1): string =>
  createHash("sha256").update([`${c.pair.id}@${c.flags}`, call, bj.id, bj.format, bj.model, bj.promptVersion].join("|")).digest("hex");

const cachePath = (dir: string, bj: BenchJudge) => join(dir, `${bj.id}-${bj.format}.jsonl`);

function loadCache(path: string): Map<string, { answer: JudgeAnswer; ms: number }> {
  const m = new Map<string, { answer: JudgeAnswer; ms: number }>();
  if (!existsSync(path)) return m;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as { key: string; answer: JudgeAnswer; ms: number };
    m.set(row.key, { answer: row.answer, ms: row.ms });
  }
  return m;
}

const LABELS = ["X", "Y"];
const permOf = (c: Condition): number[] => (c.index % 2 === 0 ? [0, 1] : [1, 0]);

function inputFor(bj: BenchJudge, c: Condition, order: number[]) {
  const sides = [c.pair.a, c.pair.b];
  const opts = { version: bj.summaryVersion, withFlags: c.flags !== "off" } as const;
  return {
    rules: ownerRulesBlock(),
    request: requestSummary(c.pair.a.features, opts),
    candidates: order.map((idx, pos) => summarize(LABELS[pos], sides[idx].features, sides[idx].names, detectDefects(sides[idx].features).map((d) => d.code), opts)),
  };
}

/** Per-call label from Jev's probabilities: X or Y when it leans at least DELTA away from even (TIE ignored), else "tie". */
function jevLabel(p: Record<string, number>): string {
  const mass = (p.X ?? 0) + (p.Y ?? 0);
  if (mass <= 0) return "tie";
  const share = (p.X ?? 0) / mass;
  return Math.abs(share - 0.5) < DELTA ? "tie" : share > 0.5 ? "X" : "Y";
}

export interface JudgeRun {
  outcomes: Outcome[];
  /** Raw answers per condition, for the results file. */
  rows: Array<{ pairId: string; flags: string; permutation: number[]; answers: JudgeAnswer[] }>;
  liveCalls: number;
  cacheHits: number;
  stopped?: "cap" | "billing" | "error";
  stopReason?: string;
}

export interface Spend {
  total: SpendTracker;
  groups: Record<"jev" | "haiku", SpendTracker>;
}

export const newSpend = (capUsd: number): Spend => ({
  total: new SpendTracker(Math.round(capUsd * 1e6)),
  groups: { jev: new SpendTracker(Math.min(Math.round(capUsd * 1e6), JEV_SUBCAP_USD * 1e6)), haiku: new SpendTracker(Math.min(Math.round(capUsd * 1e6), HAIKU_SUBCAP_USD * 1e6)) },
});

/**
 * Runs one judge over the conditions, one call at a time. Cached answers are free; a live call is checked against the
 * caps first (so at most one call is ever in flight past a cap), its estimated cost is added after. The first billing
 * error or cap stops the judge and the run keeps what it has.
 */
export async function runJudge(bj: BenchJudge, conds: Condition[], opts: { cacheDir?: string; spend: Spend; now?: () => number }): Promise<JudgeRun> {
  const dir = opts.cacheDir ?? CACHE_DIR;
  const path = cachePath(dir, bj);
  const cache = loadCache(path);
  const now = opts.now ?? (() => performance.now());
  const run: JudgeRun = { outcomes: [], rows: [], liveCalls: 0, cacheHits: 0 };

  for (const c of conds) {
    const perm = permOf(c);
    const answers: JudgeAnswer[] = [];
    const ms: number[] = [];
    for (const call of [0, 1] as const) {
      const order = call === 0 ? perm : [...perm].reverse();
      const key = cacheKey(bj, c, call);
      const hit = cache.get(key);
      if (hit) {
        run.cacheHits += 1;
        answers.push(hit.answer);
        ms.push(hit.ms);
        continue;
      }
      if (opts.spend.total.reached || opts.spend.groups[bj.group].reached) {
        run.stopped = "cap";
        run.stopReason = "spend cap reached";
        return run;
      }
      const t0 = now();
      try {
        const answer = await bj.judge.pick(inputFor(bj, c, order));
        const took = Math.round(now() - t0);
        opts.spend.total.add(answer.costMicros);
        opts.spend.groups[bj.group].add(answer.costMicros);
        run.liveCalls += 1;
        answers.push(answer);
        ms.push(took);
        if (!answer.error) {
          mkdirSync(dirname(path), { recursive: true });
          appendFileSync(path, `${JSON.stringify({ key, pairId: c.pair.id, flags: c.flags, call, answer, ms: took })}\n`);
          cache.set(key, { answer, ms: took });
        }
      } catch (err) {
        run.stopped = isBillingError(err) ? "billing" : err instanceof JevCapError ? "cap" : "error";
        run.stopReason = `${(err as Error).name}`; // the name only: never the message, which may echo provider text
        return run;
      }
    }
    const labels: [string, string] = bj.kind === "jev" ? [jevLabel(answers[0].probabilities), jevLabel(answers[1].probabilities)] : [answers[0].label, answers[1].label];
    const winner = bj.kind === "jev" ? decideB({ permutation: perm, probabilities: [answers[0].probabilities, answers[1].probabilities] }).winner : agreeBoth(labels, perm);
    run.outcomes.push({ pairId: c.pair.id, bucket: c.pair.bucket, flags: c.flags, truth: c.pair.truth, winner, labels, permutation: perm, costMicros: answers[0].costMicros + answers[1].costMicros, ms });
    run.rows.push({ pairId: c.pair.id, flags: c.flags, permutation: perm, answers });
  }
  return run;
}

/** Free baselines on the same conditions. */
export function baselineOutcomes(name: "hand" | "first" | "closer", conds: Condition[]): Outcome[] {
  return conds.map((c) => {
    const [a, b] = [c.pair.a.features, c.pair.b.features];
    let winner: number | null = null;
    let labels: [string, string] | undefined;
    if (name === "hand") {
      const [sa, sb] = [handScore(a, detectDefects(a)), handScore(b, detectDefects(b))];
      winner = sa > sb ? 0 : sb > sa ? 1 : null;
    } else if (name === "closer") {
      const asked = a.request.askedMin;
      if (asked) {
        const [ga, gb] = [Math.abs(a.totalMin / asked - 1), Math.abs(b.totalMin / asked - 1)];
        winner = ga < gb ? 0 : gb < ga ? 1 : null;
      }
    } else {
      labels = ["X", "X"]; // always the first-listed walk: the two orders disagree by construction
      winner = agreeBoth(labels, permOf(c));
    }
    return { pairId: c.pair.id, bucket: c.pair.bucket, flags: c.flags, truth: c.pair.truth, winner, ...(labels ? { labels, permutation: permOf(c) } : {}), costMicros: 0, ms: [] };
  });
}

export const handS2Rate = (conds: Condition[]): number => {
  const s2 = baselineOutcomes("hand", conds.filter((c) => c.pair.bucket === "S2"));
  return s2.length ? s2.filter((o) => o.winner === 0).length / s2.length : 0;
};

/** Offline plan: every call each judge would make, built with recording fakes (no network), with calls, estimate and caps. */
export async function planText(ids: JudgeId[], conds: Condition[], capUsd: number, cacheDir = CACHE_DIR): Promise<{ text: string; maxCalls: number; estimateUsd: number; worstUsd: number }> {
  let maxCalls = 0;
  let est = 0;
  let worst = 0;
  const lines: string[] = [];
  for (const id of ids) {
    let calls = 0;
    let judgeEst = 0;
    let judgeWorst = 0;
    const recorder = {
      jev: { spentMicros: () => 0, async call(body: Parameters<JevClient["call"]>[0]) { const m = estimateJevMicros(body); judgeEst += m; judgeWorst += m * 10; return { data: { answers: {} }, costMicros: m }; } } as JevClient,
      call: (async (req: Parameters<ProviderCall>[0]) => {
        const inTok = Math.ceil((req.system.length + req.user.length) / 3);
        judgeEst += inTok * HAIKU_PRICE[0] + HAIKU_EXPECTED_OUT_TOK * HAIKU_PRICE[1];
        judgeWorst += inTok * HAIKU_PRICE[0] + HAIKU_MAX_OUT_TOK * HAIKU_PRICE[1];
        return { text: "", inTok, outTok: 0 };
      }) as ProviderCall,
    };
    const bj = benchJudge(id, recorder);
    const cache = loadCache(cachePath(cacheDir, bj));
    for (const c of conds) for (const call of [0, 1] as const) {
      if (cache.has(cacheKey(bj, c, call))) continue;
      calls += 1;
      await bj.judge.pick(inputFor(bj, c, call === 0 ? permOf(c) : [...permOf(c)].reverse()));
    }
    maxCalls += calls;
    est += judgeEst / 1e6;
    worst += judgeWorst / 1e6;
    lines.push(`  ${id}: ${calls} calls, estimate $${(judgeEst / 1e6).toFixed(3)}`);
  }
  const text = [
    `judge-bench plan: ${conds.length} conditions x 2 orders, judges ${ids.join(", ")}`,
    ...lines,
    `max calls: ${maxCalls}`,
    `estimate: $${est.toFixed(3)} (Jev input-only at the listed $0.042/M; Haiku at $1/$5 per M, ${HAIKU_EXPECTED_OUT_TOK} output tokens a call)`,
    `worst case: $${worst.toFixed(3)} (Jev at 10x its listed price; Haiku at ${HAIKU_MAX_OUT_TOK} output tokens a call)`,
    `hard cap: $${capUsd.toFixed(2)} (sub-caps: Jev $${JEV_SUBCAP_USD}, Haiku $${HAIKU_SUBCAP_USD}); the run stops at the cap or on the first billing error`,
  ].join("\n");
  return { text, maxCalls, estimateUsd: est, worstUsd: worst };
}

/** The run's markdown summary: baselines and every judge, with gates. */
export function renderSummary(conds: Condition[], runs: Record<string, JudgeRun>): string {
  const handS2 = handS2Rate(conds);
  const parts: string[] = [];
  for (const [name, os] of [["baseline: hand scorer", baselineOutcomes("hand", conds)], ["baseline: closer to asked time", baselineOutcomes("closer", conds)], ["baseline: always first", baselineOutcomes("first", conds)]] as const) {
    parts.push(reportTable(name, buildReport(os, handS2)));
  }
  for (const [id, run] of Object.entries(runs)) {
    const g = evaluateGates(run.outcomes);
    parts.push(reportTable(`${id} (${run.liveCalls} live calls, ${run.cacheHits} cached${run.stopped ? `, STOPPED: ${run.stopped}` : ""})`, buildReport(run.outcomes, handS2)));
    parts.push(`gates ${id}: G1 ${g.g1.status} (wrong on H ${g.g1.wrongOnH}, ${g.g1.correct}/${g.g1.n}); G2 ${g.g2.status} (${g.g2.correct}/${g.g2.n}, wrong ${g.g2.wrong}); G3 ${g.g3.status} (${(g.g3.rate * 100).toFixed(0)}%); G4 ${g.g4.status} (${g.g4.points === null ? "n/a" : g.g4.points.toFixed(0)} pts); overall ${g.overall}`);
  }
  return parts.join("\n\n");
}

export { createJevClient };
