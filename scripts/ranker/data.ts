import { readFileSync } from "node:fs";

import type { RouteFeatures } from "@/lib/aligner/features";
import type { LabelledPair } from "@/lib/route-choice/ranker-fit";

/** Fixed before any cross-validation run; never tuned on held-out folds. */
export const FIT_OPTIONS = { l2: 0.01, iters: 3000, lr: 0.3 };

const DIR = "tests/llm-eval/judge-bench";
const rows = <T>(file: string): T[] => readFileSync(`${DIR}/${file}`, "utf8").trim().split("\n").map((l) => JSON.parse(l) as T);

type Side = { features: RouteFeatures };
export type TasteRow = LabelledPair & { id: string; axes: string[]; index: number };

/**
 * Training data (§16.2): the owner's taste labels, pairs.v1's injected-defect pairs (the clean side wins) and §16.1
 * hard-rule pairs made from the taste walks (a walk on a closed or back way, or breaking a rule, loses). Features only.
 */
export function trainingPairs(): { taste: TasteRow[]; pairsV1: LabelledPair[]; hard: LabelledPair[]; all: LabelledPair[] } {
  const pairs = rows<{ id: string; axes: string[]; a: Side; b: Side }>("taste-pairs.v1.jsonl");
  const picks = new Map(rows<{ pairId: string; pick: string }>("taste-labels.v1.jsonl").map((l) => [l.pairId, l.pick]));
  const taste = pairs.flatMap((p, index): TasteRow[] => {
    const pick = picks.get(p.id);
    return pick === "a" || pick === "b" ? [{ id: p.id, axes: p.axes, index, a: p.a.features, b: p.b.features, winner: pick === "a" ? 0 : 1 }] : [];
  });
  const pairsV1 = rows<{ bucket: string; truth: string; a: Side; b: Side }>("pairs.v1.jsonl")
    .filter((p) => p.truth === "a" && ["H", "S1", "S2"].includes(p.bucket))
    .map((p): LabelledPair => ({ a: p.a.features, b: p.b.features, winner: 0 }));
  const hard = pairs.slice(0, 12).flatMap(({ a }, i): LabelledPair[] => {
    const f = a.features;
    const closed: RouteFeatures = { ...f, privateM: 60, backWayM: 200, backWayShare: 200 / (f.km * 1000) };
    const broken: RouteFeatures = { ...f, rules: [...f.rules, { rule: "no_repeat", status: "not_met" }] };
    // Alternate sides so neither position is favoured.
    return i % 2 ? [{ a: closed, b: f, winner: 1 }, { a: broken, b: f, winner: 1 }] : [{ a: f, b: closed, winner: 0 }, { a: f, b: broken, winner: 0 }];
  });
  return { taste, pairsV1, hard, all: [...taste, ...pairsV1, ...hard] };
}
