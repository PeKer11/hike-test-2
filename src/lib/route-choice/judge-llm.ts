import { estimateCostMicros } from "@/lib/llm/pricing";
import { UNTRUSTED_SYSTEM_RULE } from "@/lib/llm/sanitize";
import type { ProviderCall } from "@/lib/llm/types";

import { judgeStateText, type JudgeAnswer, type JudgeInput, type RouteJudge } from "./judge";

const SYSTEM =
  "You judge two candidate walks for one walker under the owner rules. Pick the better walk. A walk that breaks a rule the other keeps is worse, even if it is longer or has more stops. " +
  'Answer "tie" only if both are equally good. List the rule ids (R1..R14) each walk breaks.';

const SCHEMA = {
  type: "object",
  properties: {
    winner: { type: "string", enum: ["X", "Y", "tie"] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    violations: {
      type: "object",
      properties: { X: { type: "array", items: { type: "string" } }, Y: { type: "array", items: { type: "string" } } },
      required: ["X", "Y"],
      additionalProperties: false,
    },
    reason: { type: "string", maxLength: 200 },
  },
  required: ["winner", "confidence", "violations", "reason"],
  additionalProperties: false,
};

export interface LlmJudgeOptions {
  model: string;
  /** Judge name in logs and cache keys. */
  name?: string;
  /** Micro-USD for one call; defaults to the pricing table. The benchmark passes a pessimistic price. */
  costOf?: (inTok: number, outTok: number) => number;
  timeoutMs?: number;
}

/**
 * Any provider as a judge, over the existing ProviderCall seam (Anthropic Haiku now; Gemini and Sol later).
 * The candidates arrive fenced as untrusted data. A reply that is not the expected JSON is recorded as an error and
 * counts as a tie; a failure of the call itself (billing, network) propagates.
 */
export function llmJudge(call: ProviderCall, opts: LlmJudgeOptions): RouteJudge {
  const costOf = opts.costOf ?? ((i: number, o: number) => estimateCostMicros(opts.model, i, o));
  return {
    name: opts.name ?? opts.model,
    async pick(input: JudgeInput, signal?: AbortSignal): Promise<JudgeAnswer> {
      const timeoutMs = opts.timeoutMs ?? 30_000;
      const res = await call({
        model: opts.model,
        system: `${SYSTEM}\n\n${UNTRUSTED_SYSTEM_RULE}`,
        user: judgeStateText(input),
        jsonSchema: SCHEMA,
        maxOutputTokens: 600,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
        timeoutMs,
        taskName: "eval",
        reasoningEffort: "low",
      });
      const costMicros = costOf(res.inTok, res.outTok);
      const labels = input.candidates.map((c) => c.label);
      try {
        const out = JSON.parse(res.text) as { winner?: unknown; confidence?: unknown; violations?: unknown; reason?: unknown };
        if (typeof out.winner !== "string" || !(out.winner === "tie" || labels.includes(out.winner))) throw new Error("bad winner");
        const violations = out.violations as Record<string, unknown> | undefined;
        const clean = (k: string): string[] => (Array.isArray(violations?.[k]) ? (violations![k] as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 14) : []);
        return {
          label: out.winner,
          probabilities: {},
          costMicros,
          ...(typeof out.confidence === "number" ? { confidence: out.confidence } : {}),
          violations: Object.fromEntries(labels.map((l) => [l, clean(l)])),
          ...(typeof out.reason === "string" ? { reason: out.reason.slice(0, 200) } : {}),
        };
      } catch (err) {
        return { label: "tie", probabilities: {}, costMicros, error: `unusable reply: ${(err as Error).message}` };
      }
    },
  };
}
