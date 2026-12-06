import type { JevClient } from "@/lib/llm/providers/jev";

import { judgeStateText, type JudgeAnswer, type JudgeInput, type RouteJudge } from "./judge";

/** A pick counts only when Jev is at least this sure; below it the answer is a tie. */
const MIN_PROB = 0.4;
const TIE = "TIE";

/** Jev as the judge: one `choice` question over the shuffled labels. Always called twice (order swap) by judgeWithSwap. */
export function jevJudge(client: JevClient): RouteJudge {
  return {
    name: "jev",
    async pick(input: JudgeInput, signal?: AbortSignal): Promise<JudgeAnswer> {
      const criteria: Record<string, { definition: string }> = {
        [TIE]: { definition: "No walk is clearly better than the others under the owner rules." },
      };
      for (const c of input.candidates) criteria[c.label] = { definition: `Walk ${c.label} is the best choice: it follows the owner rules, meets the walker's request and creates no new problem.` };
      const { data, costMicros } = await client.call(
        {
          state: judgeStateText(input),
          questions: { pick: { type: "choice", instructions: "Which candidate walk is best for this walker under the owner rules? Choose TIE if none is clearly better.", criteria } },
        },
        signal,
      );
      const probabilities = data.answers.pick?.probabilities ?? {};
      const top = Object.entries(probabilities).filter(([k]) => k === TIE || input.candidates.some((c) => c.label === k)).sort((a, b) => b[1] - a[1])[0];
      const label = top && top[0] !== TIE && top[1] >= MIN_PROB ? top[0] : "tie";
      return { label, probabilities, costMicros };
    },
  };
}
