import { randomInt } from "node:crypto";

import { ownerRulesBlock } from "@/lib/ai-builder/owner-rules";
import { wrapUntrusted } from "@/lib/llm/sanitize";

import type { JudgeRequestSummary, JudgeSummary } from "./summary";

export interface JudgeInput {
  rules: string;
  request: JudgeRequestSummary;
  /** In the order the judge sees them; labels are shuffled per call. */
  candidates: JudgeSummary[];
}

/** One judgment: a label, or "tie" when the judge is not clearly for one. */
export interface JudgeAnswer {
  label: string | "tie";
  probabilities: Record<string, number>;
  costMicros: number;
  /** Raw extras for the benchmark: Jev's own choice/confidence, an LLM judge's violations and reason, or why the answer was unusable. */
  choice?: string;
  confidence?: number;
  violations?: Record<string, string[]>;
  reason?: string;
  error?: string;
}

/** The seam for any judge (Jev now; Gemini / Sol / Haiku later for the tournament). It sees structured summaries only. */
export interface RouteJudge {
  name: string;
  pick(input: JudgeInput, signal?: AbortSignal): Promise<JudgeAnswer>;
}

export interface SwapResult {
  /** Index into the candidates passed in; null = tie (use the fallback scorer). */
  winner: number | null;
  /** The order the judge saw in call 1 (indexes into the input list). */
  permutation: number[];
  costMicros: number;
  probabilities: Array<Record<string, number>>;
  /** Mean of the two answers' confidence, when the judge gives one. */
  confidence?: number;
  /** Rule ids each candidate broke according to either answer, by input index. */
  violations?: string[][];
}

/** Fisher-Yates with the crypto RNG. */
function shuffled(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const LABELS = ["X", "Y", "Z", "W"];

/**
 * Asks twice, once in a shuffled order and once reversed, with fresh labels each time. A winner counts only when both
 * answers agree on the same walk; otherwise it is a tie and the fallback scorer decides. `rng` is a test seam.
 */
export async function judgeWithSwap(
  judge: RouteJudge,
  candidates: JudgeSummary[],
  request: JudgeRequestSummary,
  opts: { signal?: AbortSignal; order?: number[] } = {},
): Promise<SwapResult> {
  const order = opts.order ?? shuffled(candidates.length);
  const orders = [order, [...order].reverse()];
  // Both orders at once: the two answers do not depend on each other.
  const answers = await Promise.all(
    orders.map((o) => judge.pick({ rules: ownerRulesBlock(), request, candidates: o.map((idx, pos) => ({ ...candidates[idx], label: LABELS[pos] })) }, opts.signal)),
  );
  const probabilities = answers.map((ans) => ans.probabilities);
  const cost = answers.reduce((sum, ans) => sum + ans.costMicros, 0);
  const winners = answers.map((ans, k) => {
    const pos = LABELS.indexOf(ans.label);
    return ans.label === "tie" || pos < 0 || pos >= orders[k].length ? null : orders[k][pos];
  });
  const confidences = answers.flatMap((ans) => (ans.confidence !== undefined ? [ans.confidence] : []));
  const violations = answers.some((ans) => ans.violations)
    ? candidates.map((_, idx) => [...new Set(answers.flatMap((ans, k) => ans.violations?.[LABELS[orders[k].indexOf(idx)]] ?? []))].filter((id) => /^R\d{1,2}$/.test(id)))
    : undefined;
  return { ...(confidences.length ? { confidence: confidences.reduce((a, b) => a + b, 0) / confidences.length } : {}), ...(violations ? { violations } : {}), winner: winners[0] !== null && winners[0] === winners[1] ? winners[0] : null, permutation: order, costMicros: cost, probabilities };
}

/** The fenced candidate block a judge receives (place names are untrusted text). */
export const judgeStateText = (input: JudgeInput): string =>
  `${input.rules}\n\nWalker request: ${JSON.stringify(input.request)}\n\nCandidate walks:\n${wrapUntrusted({ source: "candidates", text: JSON.stringify(input.candidates), maxChars: 8_000 })}`;
