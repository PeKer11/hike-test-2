/**
 * Fits the global ranker weights (§16.2) and prints the §16.6 cross-validation report. Free: no network, no model call
 * (Haiku's answers come from the committed cache only; a missing answer is reported, never bought).
 *
 *   npx tsx scripts/ranker/fit.ts            # report only
 *   npx tsx scripts/ranker/fit.ts --write    # also writes src/lib/route-choice/ranker-weights.v1.json
 */
import { readFileSync, writeFileSync } from "node:fs";

import { detectDefects } from "@/lib/aligner/detectors";
import { handScore } from "@/lib/aligner/scorer";
import { fitLexicographic, fitWeights, lexPick, linearScore, pickWith, stratifiedFolds, tally, type Pick } from "@/lib/route-choice/ranker-fit";
import { FEATURE_NAMES } from "@/lib/route-choice/ranker-features";

import { benchJudge, newSpend, runJudge, type Condition } from "../../tests/llm-eval/judge-bench";
import { FIT_OPTIONS, trainingPairs } from "./data";

const OUT = "src/lib/route-choice/ranker-weights.v1.json";
const FOLDS = 6;
const MAX_DISAGREE = 9;

async function main() {
  const { taste, pairsV1, hard, all } = trainingPairs();
  const truth = taste.map((t) => t.winner);
  const fold = stratifiedFolds(taste.map((t) => t.axes.join("+")), FOLDS);

  const ranker: Pick[] = new Array(taste.length).fill(null);
  const lexOof: Pick[] = new Array(taste.length).fill(null);
  for (let k = 0; k < FOLDS; k += 1) {
    const train = taste.filter((_, i) => fold[i] !== k);
    const w = fitWeights([...train, ...pairsV1, ...hard], FIT_OPTIONS);
    const lex = fitLexicographic(train);
    taste.forEach((t, i) => {
      if (fold[i] !== k) return;
      ranker[i] = pickWith((f) => linearScore(w, f), t.a, t.b);
      lexOof[i] = lexPick(lex, t.a, t.b);
    });
  }

  const lexAll = fitLexicographic(taste);
  const hand = taste.map((t) => pickWith((f) => handScore(f, detectDefects(f)), t.a, t.b));
  // Haiku: cached answers only. A zero cap means a cache miss stops the run instead of calling the API.
  const raw = readFileSync("tests/llm-eval/judge-bench/taste-pairs.v1.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const conds = taste.map((t): Condition => ({ index: t.index, flags: "none", pair: { ...raw[t.index], bucket: "T", truth: null } }));
  const noCall = async () => {
    throw new Error("no live calls from the fit script");
  };
  const haikuRun = await runJudge(benchJudge("haiku", { call: noCall as never }), conds, { spend: newSpend(0) });
  const haiku = new Map(haikuRun.outcomes.map((o) => [o.pairId, o.winner as Pick]));

  const table: Array<[string, ReturnType<typeof tally>]> = [
    ["ranker, out-of-fold", tally(ranker, truth)],
    ["lexicographic, out-of-fold", tally(lexOof, truth)],
    ["lexicographic, in-sample", tally(taste.map((t) => lexPick(lexAll, t.a, t.b)), truth)],
    ["always A", tally(taste.map(() => 0), truth)],
    ["hand scorer", tally(hand, truth)],
    [`Haiku cached (${haikuRun.outcomes.length}/${taste.length} pairs)`, tally(taste.map((t) => haiku.get(t.id) ?? null), truth)],
  ];

  const w = fitWeights(all, FIT_OPTIONS).map((x) => Math.round(x * 1e4) / 1e4 || 0);
  const score = (f: Parameters<typeof linearScore>[1]) => linearScore(w, f);
  const v1 = readFileSync("tests/llm-eval/judge-bench/pairs.v1.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const hs = v1.filter((p) => p.bucket === "H" || p.bucket === "S1");
  const hsRight = hs.filter((p) => pickWith(score, p.a.features, p.b.features) === 0).length;
  const zPicks = v1.filter((p) => p.bucket === "Z").filter((p) => pickWith(score, p.a.features, p.b.features) !== null).length;

  const [r, lex] = [table[0][1], table[1][1]];
  const pass = r.agree >= lex.agree && r.disagree <= MAX_DISAGREE && hsRight === hs.length && zPicks === 0;
  const lines = [
    `| method | agree | disagree | no pick |`,
    `|---|---|---|---|`,
    ...table.map(([name, t]) => `| ${name} | ${t.agree} | ${t.disagree} | ${t.noPick} |`),
    ``,
    `pairs.v1 H/S1 (in-sample: these pairs are training data): ${hsRight}/${hs.length}; Z picks: ${zPicks}`,
    `Gate (ranker OOF agree >= lexicographic OOF agree, disagree <= ${MAX_DISAGREE}, H/S1 100%, no Z pick): ${pass ? "PASS" : "FAIL"}`,
    `Haiku run: ${haikuRun.cacheHits} cached answers, ${haikuRun.liveCalls} live calls${haikuRun.stopped ? `, stopped: ${haikuRun.stopped}` : ""}`,
  ];
  process.stdout.write(`${lines.join("\n")}\n`);

  if (process.argv.includes("--write")) {
    const file = { version: "v1", features: FEATURE_NAMES, weights: w, fit: FIT_OPTIONS, trainedOn: { taste: taste.length, pairsV1: pairsV1.length, hard: hard.length } };
    writeFileSync(OUT, `${JSON.stringify(file, null, 2)}\n`);
    process.stdout.write(`wrote ${OUT}\n`);
  }
}

void main();
