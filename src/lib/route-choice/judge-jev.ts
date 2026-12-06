import type { JevClient } from "@/lib/llm/providers/jev";

import { judgeStateText, type JudgeAnswer, type JudgeInput, type RouteJudge } from "./judge";
import { summaryLine, type JudgeRequestSummary } from "./summary";

/** A pick counts only when Jev is at least this sure; below it the answer is a tie. */
const MIN_PROB = 0.4;
const TIE = "TIE";

/**
 * j0: today's format (the product default). j1: self-describing options, each definition is the walk itself.
 * j2: j1 without the TIE option. j1 and j2 expect summary v2 candidates.
 */
export type JevFormat = "j0" | "j1" | "j2";

/** The request in one plain-English line (j1 state). Place names are reduced to plain text. */
export function requestLine(r: JudgeRequestSummary): string {
  const bits = [
    r.askedMin ? `${r.askedMin} minutes` : "no set time",
    r.loop ? "a loop (back to the start)" : "",
    r.directTo ? "a direct route to the destination with nothing extra" : "",
    r.count !== undefined ? `exactly ${r.count} stop${r.count === 1 ? "" : "s"}` : "",
    r.vagueCount ? `a vague amount of stops (${r.vagueCount[0]} or ${r.vagueCount[1]}): the smaller` : "",
    r.focusKinds?.length ? `${r.focusStrict ? "only" : "mostly"} ${r.focusKinds.join(", ")} stops` : "",
    r.excludeKinds?.length ? `no ${r.excludeKinds.join(", ")}` : "",
    r.askedStops?.length ? `must include ${r.askedStops.map((n) => n.replace(/[^\p{L}\p{N} '&.,()-]/gu, "")).join(", ")}` : "",
    r.destination ? "ends at a destination the walker named" : "",
    r.night ? "at night" : "",
  ].filter(Boolean);
  return `The walker asked for ${bits.join("; ")}.`;
}

/** Jev as the judge: one `choice` question over the shuffled labels. Always called twice (order swap) by judgeWithSwap. */
export function jevJudge(client: JevClient, opts: { format?: JevFormat } = {}): RouteJudge {
  const format = opts.format ?? "j0";
  return {
    name: format === "j0" ? "jev" : `jev-${format}`,
    async pick(input: JudgeInput, signal?: AbortSignal): Promise<JudgeAnswer> {
      const criteria: Record<string, { definition: string }> = {};
      let state: string;
      let instructions: string;
      if (format === "j0") {
        criteria[TIE] = { definition: "No walk is clearly better than the others under the owner rules." };
        for (const c of input.candidates) criteria[c.label] = { definition: `Walk ${c.label} is the best choice: it follows the owner rules, meets the walker's request and creates no new problem.` };
        state = judgeStateText(input);
        instructions = "Which candidate walk is best for this walker under the owner rules? Choose TIE if none is clearly better.";
      } else {
        if (format === "j1") criteria[TIE] = { definition: "Both follow the owner rules equally; they differ only in names or a few minutes." };
        for (const c of input.candidates) criteria[c.label] = { definition: summaryLine(c, input.request) };
        state = `${input.rules}\n\n${requestLine(input.request)}`;
        instructions = `Which walk is better for this walker under the owner rules? A walk that breaks a rule the other keeps is worse, even if it is longer or has more stops.${format === "j1" ? " Choose TIE only if they are equally good." : ""}`;
      }
      const { data, costMicros } = await client.call({ state, questions: { pick: { type: "choice", instructions, criteria } } }, signal);
      const answer = data.answers.pick;
      const probabilities = answer?.probabilities ?? {};
      const known = Object.entries(probabilities).filter(([k]) => (format !== "j2" && k === TIE) || input.candidates.some((c) => c.label === k));
      const top = known.sort((a, b) => b[1] - a[1])[0];
      const extras = { ...(answer?.choice !== undefined ? { choice: answer.choice } : {}), ...(answer?.confidence !== undefined ? { confidence: answer.confidence } : {}), ...(top ? {} : { error: "no usable probabilities" }) };
      const label = !top || top[0] === TIE ? "tie" : format === "j2" || top[1] >= MIN_PROB ? top[0] : "tie";
      return { label, probabilities, costMicros, ...extras };
    },
  };
}
