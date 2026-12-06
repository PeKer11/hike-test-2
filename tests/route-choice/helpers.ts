import type { RouteCandidate } from "@/lib/route-choice";
import type { RouteJudge } from "@/lib/route-choice/judge";

import { feat, stop } from "../aligner/helpers";

import type { RouteFeatures } from "@/lib/aligner/features";

export type Cand = RouteCandidate<string>;

export const cand = (label: "A" | "B" | "C", ids: string[], over: Partial<RouteFeatures> = {}, request: RouteFeatures["request"] = { askedMin: 60 }): Cand => ({
  label,
  features: feat(ids.map((id) => stop(id, "park")), { totalMin: 55, ...over }, request),
  names: ids.map((id) => `Place ${id}`),
  payload: label + ids.join(""),
});

/** A judge that answers with a fixed label (in the labels it is shown) and counts its calls. */
export function fakeJudge(answer: (labels: string[], call: number) => string): RouteJudge & { calls: number } {
  const j = {
    name: "fake",
    calls: 0,
    async pick(input: { candidates: Array<{ label: string }> }) {
      j.calls += 1;
      return { label: answer(input.candidates.map((c) => c.label), j.calls), probabilities: {}, costMicros: 10 };
    },
  };
  return j as never;
}
