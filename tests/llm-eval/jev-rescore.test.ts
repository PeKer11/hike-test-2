import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { handScore } from "@/lib/aligner/scorer";

import { feat, stop } from "../aligner/helpers";

// Free re-score of the logged 12-06 Jev probabilities (no network). The results file is local, not committed.
const FILE = "tests/llm-eval/results/jev-experiment-2026-12-06.jsonl";
const ASKED = 90;
const LABELS = ["X", "Y"];

interface Row {
  id: string;
  candidates: Array<{ totalMin: number }>;
  permutation: number[];
  probabilities: Array<Record<string, number>>;
}

const rows = (): Row[] =>
  readFileSync(FILE, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Row).filter((r) => r.probabilities && r.candidates.length === 2);

/** Label the judge saw for candidate `idx` in call `call` (call 2 is the reversed order). */
const labelOf = (r: Row, call: 0 | 1, idx: number) => LABELS[(call === 0 ? r.permutation : [...r.permutation].reverse()).indexOf(idx)];

/** R-a: today's rule. A call picks its top label only when it is not TIE and >= 0.4; a winner needs both calls to agree. */
function ruleA(r: Row): number | null {
  const picks = ([0, 1] as const).map((call) => {
    const top = Object.entries(r.probabilities[call]).sort((a, b) => b[1] - a[1])[0];
    if (!top || top[0] === "TIE" || top[1] < 0.4) return null;
    return [0, 1].find((idx) => labelOf(r, call, idx) === top[0]) ?? null;
  });
  return picks[0] !== null && picks[0] === picks[1] ? picks[0] : null;
}

/** Share of candidate 1 among X+Y in each call. */
const shares = (r: Row) =>
  ([0, 1] as const).map((call) => {
    const p = r.probabilities[call];
    return p[labelOf(r, call, 1)] / (p.X + p.Y);
  });

const handPick = (r: Row): number => {
  const score = (min: number) => handScore(feat([stop("a")], { totalMin: min }, { askedMin: ASKED }), []);
  return score(r.candidates[1].totalMin) > score(r.candidates[0].totalMin) ? 1 : 0;
};

describe.skipIf(!existsSync(FILE))("re-score of the 12-06 Jev run", () => {
  it("R-a reproduces the 9 of 9 ties", () => {
    expect(rows()).toHaveLength(9);
    expect(rows().map(ruleA)).toEqual(Array(9).fill(null));
  });
  it("leaving TIE out, Jev leaned the same way in both orders in 9 of 9 and matched the hand scorer in 9 of 9", () => {
    for (const r of rows()) {
      const [s1, s2] = shares(r);
      expect(Math.sign(s1 - 0.5)).toBe(Math.sign(s2 - 0.5));
      expect(s1 > 0.5 ? 1 : 0).toBe(handPick(r));
    }
  });
  it("R-b (delta 0.15, mean share over both orders) is decisive in 8 of 9, consistent across orders and equal to the hand scorer", () => {
    const all = rows();
    const decisive = all.filter((r) => Math.abs(shares(r).reduce((a, b) => a + b, 0) / 2 - 0.5) >= 0.15);
    expect(decisive).toHaveLength(8);
    expect(all.find((r) => !decisive.includes(r))?.id).toBe("C06");
    for (const r of decisive) {
      const [s1, s2] = shares(r);
      expect(s1 > 0.5).toBe(s2 > 0.5);
      expect((s1 + s2) / 2 > 0.5 ? 1 : 0).toBe(handPick(r));
    }
  });
});
