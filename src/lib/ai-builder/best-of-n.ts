import { z } from "zod";

import { detectDefects } from "@/lib/aligner/detectors";
import { routeFeatures, type RouteFeatures, type RouteRequest } from "@/lib/aligner/features";
import { variantC } from "@/lib/aligner";
import { createJevClient } from "@/lib/llm/providers/jev";
import { estimateCallMicros, estimateCostMicros } from "@/lib/llm/pricing";
import type { ChatMessage, ToolDef, callOpenAiTools } from "@/lib/llm/providers/openai-tools";
import type { ProviderChoice } from "@/lib/llm/config";
import type { PlacesGate } from "@/lib/api/places-quota";
import type { AssistantState, BuildAction, Candidate } from "@/lib/assistant/state";
import { runTool } from "@/lib/assistant/tools";
import { chooseRoute, logChoice, type ChoiceLog, type RouteCandidate } from "@/lib/route-choice";
import { addDailySpend, dailyCapReached, judgeDisabledToday, routeChoiceFlags, type RouteChoiceFlags } from "@/lib/route-choice/flags";
import { jevJudge } from "@/lib/route-choice/judge-jev";
import type { RouteJudge } from "@/lib/route-choice/judge";
import type { RoutingBudget } from "@/lib/walk/routing-budget";

import { OWNER_RULES_VERSION } from "./owner-rules";

const ALT_MAX_OUTPUT_TOKENS = 600;
const ALT_TOOL: ToolDef = {
  type: "function",
  function: {
    name: "propose_alternatives",
    description: "Propose ONE different walk made only of places you already found (ids from the tool results). It must differ from the walk you built by at least 2 stops or by the order.",
    parameters: {
      type: "object",
      properties: { walks: { type: "array", maxItems: 1, items: { type: "object", properties: { stop_ids: { type: "array", items: { type: "string" }, maxItems: 12 }, ordered: { type: "boolean" }, why: { type: "string", maxLength: 120 } }, required: ["stop_ids"] } } },
      required: ["walks"],
    },
  },
};
const AltArgs = z.object({ walks: z.array(z.object({ stop_ids: z.array(z.string().max(40)).min(1).max(12), ordered: z.boolean().optional() })).max(3) });

export interface BestOfNContext {
  flags?: RouteChoiceFlags;
  userId?: string;
  choice: ProviderChoice;
  effort?: string;
  call: typeof callOpenAiTools;
  places?: PlacesGate;
  budget: RoutingBudget;
  state: AssistantState;
  /** The conversation so far, ending with A's build_walk result. */
  messages: ChatMessage[];
  signal: AbortSignal;
  /** Spent so far by the build, micro-USD, and the most it may spend. */
  billedMicros: number;
  ceilingMicros: number;
  action: BuildAction;
  output: string;
  request: RouteRequest;
  pinnedIds: string[];
  /** Test seam; default builds the Jev judge from env. */
  judge?: RouteJudge | null;
}

/** Eval hook: sees every candidate of a build and the choice. Never set in production. */
export interface BestOfNEvent {
  candidates: Array<{ label: string; features: RouteFeatures; defects: string[] }>;
  log: ChoiceLog;
  winner: string;
  extraMicros: number;
}
let observer: ((e: BestOfNEvent) => void) | null = null;
export const setBestOfNObserver = (fn: ((e: BestOfNEvent) => void) | null): void => {
  observer = fn;
};

export interface BestOfNResult {
  /** The action to return; the original when A stays. */
  action: BuildAction;
  /** What B and the judge cost on top of the build, micro-USD. */
  extraMicros: number;
}

const verdictOf = (output: string): Parameters<typeof routeFeatures>[0]["verdict"] | null => {
  try {
    const v = (JSON.parse(output) as { verdict?: { totalMin?: number; walkKm?: number; rules?: Array<{ rule: string; status: string; value?: number }> } }).verdict;
    return v && typeof v.totalMin === "number" && Array.isArray(v.rules) ? { totalMin: v.totalMin, walkKm: v.walkKm ?? 0, rules: v.rules as never } : null;
  } catch {
    return null;
  }
};

function judgeFor(flags: RouteChoiceFlags): RouteJudge | null {
  if (flags.judge === "none" || judgeDisabledToday() || !process.env.JEV_KEY || process.env.JEV_DISABLED === "1") return null;
  return jevJudge(createJevClient({ capMicros: Math.round(flags.judgeCeilingUsd * 1_000_000), timeoutMs: flags.judgeTimeoutMs }));
}

/**
 * Compares Sonnet's walk A with an alternative B (one continuation call) and a deterministic variant C, and picks one.
 * Never throws: on any failure A stays. Callers must check eligibility first (flag, user, fresh build, not mid-walk).
 */
export async function bestOfN(ctx: BestOfNContext): Promise<BestOfNResult> {
  const flags = ctx.flags ?? routeChoiceFlags();
  const keepA: BestOfNResult = { action: ctx.action, extraMicros: 0 };
  if (dailyCapReached(flags)) return keepA;
  const verdictA = verdictOf(ctx.output);
  if (!verdictA) return keepA;
  const featuresA = routeFeatures({ stops: ctx.action.stops, verdict: verdictA, request: ctx.request, pinnedIds: ctx.pinnedIds });
  let extra = 0;

  const check = async (ids: string[], ordered: boolean, label: "B" | "C"): Promise<RouteCandidate<BuildAction> | null> => {
    const clone = structuredClone(ctx.state);
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ids, ordered }), clone, ctx.budget, undefined, ctx.places);
    const v = run.action ? verdictOf(run.output) : null;
    if (!run.action || !v) return null;
    const features: RouteFeatures = routeFeatures({ stops: run.action.stops, verdict: v, request: ctx.request, pinnedIds: ctx.pinnedIds });
    return { label, features, names: run.action.stops.map((s) => s.name), payload: run.action };
  };

  const makeB = async () => {
    const messages: ChatMessage[] = [...ctx.messages, { role: "user", content: "Now call propose_alternatives with one different walk made only of places you already found." }];
    if (ctx.billedMicros + extra + estimateCallMicros(ctx.choice.model, { messages, tools: [ALT_TOOL], maxOutputTokens: ALT_MAX_OUTPUT_TOKENS }) > ctx.ceilingMicros) return null;
    const res = await ctx.call({ model: ctx.choice.model, messages, tools: [ALT_TOOL], maxOutputTokens: ALT_MAX_OUTPUT_TOKENS, signal: ctx.signal, reasoningEffort: "medium" });
    extra += estimateCostMicros(ctx.choice.model, res.inTok, res.outTok);
    const tc = res.toolCalls.find((t) => t.function.name === "propose_alternatives");
    if (!tc) return null;
    let walk;
    try {
      walk = AltArgs.parse(JSON.parse(tc.function.arguments)).walks[0];
    } catch {
      return null;
    }
    const known = new Set(ctx.state.candidates.map((c) => c.id));
    if (!walk || walk.stop_ids.some((id) => !known.has(id))) return null;
    return check(walk.stop_ids, walk.ordered === true, "B");
  };

  const pool = ctx.state.candidates.map((c: Candidate) => ({
    id: c.id,
    category: c.category,
    excluded: Boolean(ctx.state.exclude?.categories.includes(c.category as never) || ctx.state.exclude?.placeIds.includes(c.placeId)),
    rating: c.rating,
  }));
  const makeC = async () => {
    const c = variantC(featuresA, pool);
    if (!c) return null;
    return check(c.applied.stopIds, true, "C");
  };

  const judge = ctx.judge === undefined ? judgeFor(flags) : ctx.judge;
  const required = featuresA.stops.filter((s) => s.pinned || s.asked).map((s) => s.id);
  const { winner, log, all } = await chooseRoute<BuildAction>({
    a: { label: "A", features: featuresA, names: ctx.action.stops.map((s) => s.name), payload: ctx.action },
    makeB,
    makeC,
    requiredIds: required,
    judge,
    judgeFits: () => ctx.billedMicros + extra + Math.round(flags.judgeCeilingUsd * 1_000_000) <= ctx.ceilingMicros,
    deadlineMs: flags.deadlineMs,
    judgeTimeoutMs: flags.judgeTimeoutMs,
  });
  extra += log.costMicros.judge;
  addDailySpend(extra);
  logChoice(OWNER_RULES_VERSION, log, { defectsA: detectDefects(featuresA).map((d) => d.code), costMicros: { B: extra - log.costMicros.judge, judge: log.costMicros.judge }, shadow: flags.shadow });
  observer?.({ candidates: all.map((c) => ({ label: c.label, features: c.features, defects: detectDefects(c.features).map((d) => d.code) })), log, winner: winner.label, extraMicros: extra });
  return { action: flags.shadow ? ctx.action : winner.payload, extraMicros: extra };
}
