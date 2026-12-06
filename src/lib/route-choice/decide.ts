/**
 * Pure decision rules applied to the raw answers of a judge on one pair (two orders asked: call 1 in `permutation`,
 * call 2 reversed). No network; the same cached answers can be re-scored with any rule. Candidates are 0 and 1.
 */
export interface RawPair {
  /** The order call 1 saw: permutation[pos] = candidate index shown under LABELS[pos]. */
  permutation: number[];
  /** Per call, the probability of each label ("X", "Y", "TIE"). */
  probabilities: Array<Record<string, number>>;
}

const LABELS = ["X", "Y"];
const TOP_MIN = 0.4;

/** The candidate index shown under `label` in `call` (0 or 1), or null for an unknown label. */
function candidateOf(permutation: number[], call: number, label: string): number | null {
  const order = call === 0 ? permutation : [...permutation].reverse();
  const pos = LABELS.indexOf(label);
  return pos < 0 || pos >= order.length ? null : order[pos];
}

/** A winner counts only when both calls name the same candidate. `labels` are what the judge said per call ("X", "Y" or "tie"). */
export function agreeBoth(labels: string[], permutation: number[]): number | null {
  const picks = labels.slice(0, 2).map((l, call) => (l === "tie" ? null : candidateOf(permutation, call, l)));
  return picks.length === 2 && picks[0] !== null && picks[0] === picks[1] ? picks[0] : null;
}

/** R-a: today's rule (jevJudge + judgeWithSwap), kept to reproduce the 12-06 run. The top label must not be TIE and must be >= 0.4. */
export function decideA(raw: RawPair): number | null {
  const labels = raw.probabilities.map((p) => {
    const top = Object.entries(p).sort((a, b) => b[1] - a[1])[0];
    return top && top[0] !== "TIE" && top[1] >= TOP_MIN ? top[0] : "tie";
  });
  return agreeBoth(labels, raw.permutation);
}

export const DELTA = 0.15;
export const TAU = 0.8;

export interface DecisionB {
  /** Candidate index, or null for a tie. */
  winner: number | null;
  /** Mean over both calls of P(candidate 1) / (P(X) + P(Y)); 0.5 when a call has no X/Y mass. */
  share: number;
  /** Mean P(TIE) over both calls. */
  tie: number;
  abstained: boolean;
}

/** R-b: ignore TIE, compare the walks; decisive when |share - 0.5| >= delta; abstain when the mean P(TIE) >= tau. */
export function decideB(raw: RawPair, opts: { delta?: number; tau?: number } = {}): DecisionB {
  const delta = opts.delta ?? DELTA;
  const tau = opts.tau ?? TAU;
  const calls = raw.probabilities.slice(0, 2);
  const shares = calls.map((p, call) => {
    const mass = (p.X ?? 0) + (p.Y ?? 0);
    const label = LABELS.find((l) => candidateOf(raw.permutation, call, l) === 1);
    return mass > 0 && label ? (p[label] ?? 0) / mass : 0.5;
  });
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const share = mean(shares);
  const tie = mean(calls.map((p) => p.TIE ?? 0));
  const abstained = tie >= tau;
  const decisive = !abstained && Math.abs(share - 0.5) >= delta;
  return { winner: decisive ? (share > 0.5 ? 1 : 0) : null, share, tie, abstained };
}
