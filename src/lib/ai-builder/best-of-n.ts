import { z } from "zod";

import { detectDefects } from "@/lib/aligner/detectors";
import { routeFeatures, type RouteFeatures, type RouteRequest } from "@/lib/aligner/features";
import { variantC } from "@/lib/aligner";
import { callAnthropic } from "@/lib/llm/providers/anthropic";
import { createJevClient } from "@/lib/llm/providers/jev";
import { estimateCallMicros, estimateCostMicros } from "@/lib/llm/pricing";
import type { ChatMessage, ToolDef, callOpenAiTools } from "@/lib/llm/providers/openai-tools";
import type { ProviderChoice } from "@/lib/llm/config";
import type { PlacesGate } from "@/lib/api/places-quota";
import { placeScore, stopMinutes, visitMinutesAt, type AssistantState, type BuildAction, type Candidate } from "@/lib/assistant/state";
import { runTool } from "@/lib/assistant/tools";
import { chooseRoute, logChoice, type ChoiceLog, type Generated, type Label } from "@/lib/route-choice";
import { addDailySpend, bestOfNDisabledToday, dailyCapReached, judgeDisabledToday, routeChoiceFlags, type RouteChoiceFlags } from "@/lib/route-choice/flags";
import { bestOfNDailyCap, type BestOfNDailyCap } from "@/lib/route-choice/daily-cap";
import { jevJudge } from "@/lib/route-choice/judge-jev";
import type { RouteJudge } from "@/lib/route-choice/judge";
import { llmJudge } from "@/lib/route-choice/judge-llm";
import { GLOBAL_WEIGHTS, RANKER_VERSION, rankerPick } from "@/lib/route-choice/ranker";
import { profileStart, type ProfileSettings } from "@/lib/route-choice/profile-start";
import { choiceRow, storeChoice } from "@/lib/route-choice/store";
import { loadPosterior } from "@/lib/route-choice/taste-store";
import { mixSwap, onePlus, oneLess, type GenStop } from "@/lib/route-choice/generators";
import { detourMinutes, measureStreets, parseStreets, streetQuery } from "@/lib/route-choice/street-facts";
import { loadWalkerFacts } from "@/lib/route-choice/walker";
import { runOverpassQuery } from "@/lib/attractions/overpass-client";
import { getDirections } from "@/lib/api/ors-client";
import type { Coordinates } from "@/lib/types";
import { corridorQuery, parseBackWays, type BackWay } from "@/lib/walk/back-ways";
import type { RoutingBudget } from "@/lib/walk/routing-budget";
import { DEFAULT_PACE_MIN_PER_KM } from "@/lib/walk/pace";
import { runComfort } from "@/lib/walk/route-comfort-run";

import { OWNER_RULES_VERSION } from "./owner-rules";

const ALT_MAX_OUTPUT_TOKENS = 2000;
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
  /** Test seam; default builds the judge from env. */
  judge?: RouteJudge | null;
  /** Test seam; default asks Overpass for the back-ways around the walks. */
  fetchWays?: (line: Coordinates[]) => Promise<BackWay[]>;
  /** Test seam; default is the router (Dcomfort only, under ROUTE_GENERATORS). */
  directions?: typeof getDirections;
  /** The id the build's event row is stored under, when the walker's app was given it (ROUTE_TASTE_LEARN). */
  eventId?: string;
  /** The walker's stated settings: the ranker's starting offset (§16.2), never stored. */
  profile?: ProfileSettings;
  /** Test seam; default is the shared llm_usage store. */
  dailyCap?: BestOfNDailyCap;
}

const overpassWays = async (line: Coordinates[]) => parseBackWays((await runOverpassQuery(corridorQuery(line))) as unknown as Parameters<typeof parseBackWays>[0]);
/** Back-ways and the stops' OSM interest in one Overpass request. */
const overpassStreets = async (line: Coordinates[], stops: Coordinates[]) => parseStreets((await runOverpassQuery(streetQuery(line, stops))) as unknown as Parameters<typeof parseStreets>[0]);

/** Start, the stops in order, and the start again on a loop. */
const waypointsOf = (a: BuildAction): Coordinates[] => [a.origin, ...a.stops.map((s) => s.coordinates), ...(a.params.endDistanceKm === 0 ? [a.origin] : [])];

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

/** Every tool call needs a result before the next user turn; A's build ended the loop, so later calls have none. */
function answerAll(messages: ChatMessage[]): ChatMessage[] {
  const answered = new Set(messages.flatMap((m) => (m.role === "tool" ? [m.tool_call_id] : [])));
  const open = messages.flatMap((m) => (m.role === "assistant" ? (m.tool_calls ?? []).filter((t) => !answered.has(t.id)) : []));
  return [...messages, ...open.map((t): ChatMessage => ({ role: "tool", tool_call_id: t.id, content: JSON.stringify({ skipped: "walk already built" }) }))];
}

/** The first rule a refused build_walk broke. */
function refusal(output: string): string {
  return verdictOf(output)?.rules.find((r) => r.status === "not_met")?.rule ?? "other";
}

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

export function judgeFor(flags: RouteChoiceFlags): { judge: RouteJudge; summaryVersion?: 2 } | null {
  if (flags.judge === "none" || judgeDisabledToday()) return null;
  if (flags.judge === "jev") {
    if (!process.env.JEV_KEY || process.env.JEV_DISABLED === "1") return null;
    return { judge: jevJudge(createJevClient({ capMicros: Math.round(flags.judgeCeilingUsd * 1_000_000), timeoutMs: flags.judgeTimeoutMs })) };
  }
  // Haiku only watches for now: outside shadow it can never change what the walker gets.
  if (!flags.shadow) {
    console.warn("[route-choice] the Haiku judge runs only with ROUTE_BEST_OF_N_SHADOW: using the hand scorer");
    return null;
  }
  // v2 summaries with flags on: the format it passed the benchmark with.
  return { judge: llmJudge(callAnthropic, { model: flags.judge, name: "haiku", timeoutMs: flags.judgeTimeoutMs }), summaryVersion: 2 };
}

/**
 * Compares Sonnet's walk A with an alternative B (one continuation call) and a deterministic variant C, and picks one.
 * Never throws: on any failure A stays. Callers must check eligibility first (flag, user, fresh build, not mid-walk).
 */
export async function bestOfN(ctx: BestOfNContext): Promise<BestOfNResult> {
  const flags = ctx.flags ?? routeChoiceFlags();
  const keepA: BestOfNResult = { action: ctx.action, extraMicros: 0 };
  if (dailyCapReached(flags) || bestOfNDisabledToday() || !verdictOf(ctx.output)) return keepA;
  // The day's cap lives in the shared usage store (fail closed). B and the judge must fit what is left of the build's ceiling, so that is the hold.
  const cap = ctx.dailyCap ?? bestOfNDailyCap(undefined, flags.dailyUsd);
  const hold = Math.max(0, ctx.ceilingMicros - ctx.billedMicros);
  if (!(await cap.reserve(hold))) return keepA;
  let spent: number | null = null;
  try {
    const out = await compareWalks(ctx, flags);
    spent = out.extraMicros;
    return out;
  } finally {
    // A throw keeps the whole hold: what B cost is then unknown.
    await cap.settle(spent ?? hold, hold);
  }
}

async function compareWalks(ctx: BestOfNContext, flags: RouteChoiceFlags): Promise<BestOfNResult> {
  const keepA: BestOfNResult = { action: ctx.action, extraMicros: 0 };
  const verdictA = verdictOf(ctx.output);
  if (!verdictA) return keepA;
  const walker = ctx.userId ? await loadWalkerFacts(ctx.userId) : null;
  const features = (action: BuildAction, verdict: NonNullable<ReturnType<typeof verdictOf>>) =>
    routeFeatures({
      stops: action.stops,
      verdict,
      request: ctx.request,
      pinnedIds: ctx.pinnedIds,
      visitMin: Object.fromEntries(action.stops.map((c) => [c.id, visitMinutesAt(c, action.params)])),
      votes: Object.fromEntries(action.stops.flatMap((c) => (walker?.vote(c) ? [[c.id, walker.vote(c)!]] : []))),
      ...(action.geometry ? { detourMin: detourMinutes(action.stops.map((c) => c.id), action.geometry, waypointsOf(action), action.params.paceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM) } : {}),
    });
  const featuresA = features(ctx.action, verdictA);
  let extra = 0;
  let pendingB: Promise<unknown> | undefined;

  const check = async (ids: string[], ordered: boolean, label: Exclude<Label, "A">): Promise<Generated<BuildAction>> => {
    const clone = structuredClone(ctx.state);
    const run = await runTool("build_walk", JSON.stringify({ stop_ids: ids, ordered }), clone, ctx.budget, undefined, ctx.places);
    const v = run.action ? verdictOf(run.output) : null;
    if (!run.action || !v) return { skip: `refused:${refusal(run.output)}` };
    return { candidate: { label, features: features(run.action, v), names: run.action.stops.map((s) => s.name), payload: run.action } };
  };

  const makeB = async (): Promise<Generated<BuildAction>> => {
    const messages: ChatMessage[] = [...answerAll(ctx.messages), { role: "user", content: "Now call propose_alternatives with one different walk made only of places you already found." }];
    if (ctx.billedMicros + extra + estimateCallMicros(ctx.choice.model, { messages, tools: [ALT_TOOL], maxOutputTokens: ALT_MAX_OUTPUT_TOKENS }) > ctx.ceilingMicros) return { skip: "over_ceiling" };
    const sent = ctx.call({ model: ctx.choice.model, messages, tools: [ALT_TOOL], maxOutputTokens: ALT_MAX_OUTPUT_TOKENS, signal: ctx.signal, reasoningEffort: "low" });
    pendingB = sent;
    const res = await sent;
    extra += estimateCostMicros(ctx.choice.model, res.inTok, res.outTok);
    const tc = res.toolCalls.find((t) => t.function.name === "propose_alternatives");
    // The Anthropic path drops a tool call cut off by max_tokens, so a full budget with no call means that.
    if (!tc) return { skip: res.outTok >= ALT_MAX_OUTPUT_TOKENS ? "max_tokens" : "no_tool_call" };
    let walk;
    try {
      walk = AltArgs.parse(JSON.parse(tc.function.arguments)).walks[0];
    } catch {
      return { skip: "bad_args" };
    }
    if (!walk) return { skip: "bad_args" };
    const known = new Set(ctx.state.candidates.map((c) => c.id));
    if (walk.stop_ids.some((id) => !known.has(id))) return { skip: "unknown_ids" };
    return check(walk.stop_ids, walk.ordered === true, "B");
  };

  const pool = ctx.state.candidates.map((c: Candidate) => ({
    id: c.id,
    category: c.category,
    excluded: Boolean(ctx.state.exclude?.categories.includes(c.category as never) || ctx.state.exclude?.placeIds.includes(c.placeId)),
    rating: c.rating,
    visitMin: stopMinutes(c, ctx.state.params),
  }));
  const makeC = async (): Promise<Generated<BuildAction>> => {
    const c = variantC(featuresA, pool);
    if (!c) return { skip: "no_defect" };
    return check(c.applied.stopIds, true, "C");
  };

  // The free D generators (§16.4): every walk they make goes through the same build_walk check, under the turn's routing budget.
  const pace = ctx.action.params.paceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM;
  const genStop = (c: Candidate): GenStop => ({
    id: c.id,
    category: c.category,
    coordinates: c.coordinates,
    visitMin: stopMinutes(c, ctx.state.params),
    // Google's rating only live, to choose what to try: never stored.
    interest: placeScore(c) / 5,
    required: ctx.pinnedIds.includes(c.id) || c.asked === true,
    excluded: Boolean(ctx.state.exclude?.categories.includes(c.category as never) || ctx.state.exclude?.placeIds.includes(c.placeId)),
  });
  const genWalk = { origin: ctx.action.origin, stops: ctx.action.stops.map(genStop), loop: ctx.action.params.endDistanceKm === 0 };
  const genPool = ctx.state.candidates.map(genStop);
  const fromIds = (label: Exclude<Label, "A" | "B" | "C">, ids: string[] | null) => async (): Promise<Generated<BuildAction>> => (ids ? check(ids, true, label) : { skip: "none" });
  const makeComfort = async (): Promise<Generated<BuildAction>> => {
    if (!ctx.action.geometry) return { skip: "no_geometry" };
    ctx.budget.take();
    const res = await runComfort(
      { waypoints: waypointsOf(ctx.action), geometry: ctx.action.geometry, level: ctx.request.streetLevel ?? "balanced", night: ctx.request.night === true },
      { fetchWays: ctx.fetchWays ?? overpassWays, directions: ctx.directions ?? getDirections },
    );
    if (!res.candidate) return { skip: "no_better_line" };
    const kmC = res.candidate.distanceM / 1000;
    // A's facts on the new line; its back-ways are measured again with the others.
    const featuresC = { ...featuresA, backWayM: undefined, backWayShare: undefined, privateM: undefined, stops: featuresA.stops.map((x) => ({ ...x, legBackWayM: undefined })), km: kmC, totalMin: featuresA.totalMin + (kmC - featuresA.km) * pace };
    return { candidate: { label: "Dcomfort", features: featuresC, names: ctx.action.stops.map((x) => x.name), payload: { ...ctx.action, geometry: res.candidate.geometry } } };
  };
  const spareMin = ctx.request.askedMin ? ctx.request.askedMin * 1.05 - verdictA.totalMin : 0;
  const makeMore = flags.generators
    ? [
        { label: "D+" as const, make: fromIds("D+", onePlus(genWalk, genPool, spareMin, pace)) },
        { label: "D-" as const, make: fromIds("D-", oneLess(genWalk)) },
        { label: "Dmix" as const, make: fromIds("Dmix", mixSwap(genWalk, genPool)) },
        { label: "Dcomfort" as const, make: makeComfort },
      ]
    : undefined;

  // The walker's learned offset (consent-gated inside); guests and walkers without consent get the global weights.
  const posterior = flags.ranker !== "off" && ctx.userId ? await loadPosterior(ctx.userId) : null;
  const start = profileStart(ctx.profile ?? {});
  const chosen = ctx.judge === undefined ? judgeFor(flags) : ctx.judge && { judge: ctx.judge, summaryVersion: undefined };
  const required = featuresA.stops.filter((s) => s.pinned || s.asked).map((s) => s.id);
  const { winner, log, all } = await chooseRoute<BuildAction>({
    a: { label: "A", features: featuresA, names: ctx.action.stops.map((s) => s.name), payload: ctx.action },
    makeB,
    makeC,
    makeMore,
    requiredIds: required,
    enrich: (walks) => measureStreets(walks.map((w) => ({ features: w.features, geometry: w.payload.geometry, waypoints: waypointsOf(w.payload) })), ctx.fetchWays ?? overpassStreets),
    judge: chosen?.judge ?? null,
    summaryVersion: chosen?.summaryVersion,
    judgeFits: () => ctx.billedMicros + extra + Math.round(flags.judgeCeilingUsd * 1_000_000) <= ctx.ceilingMicros,
    deadlineMs: flags.deadlineMs,
    judgeTimeoutMs: flags.judgeTimeoutMs,
    ...(flags.ranker !== "off"
      ? {
          ranker: {
            mode: flags.ranker,
            pick: (walks) => rankerPick(walks, { weights: GLOBAL_WEIGHTS.map((w, i) => w + start[i]), ...(posterior ? { posterior } : {}) }),
            // Google ratings only live, at a fixed weight: how much better than an average place the stops look.
            bonus: (c) => (c.payload.stops.length ? c.payload.stops.reduce((s, x) => s + placeScore(x), 0) / c.payload.stops.length - 4 : 0),
          },
        }
      : {}),
  });
  // Nobody is waiting in shadow, so a B that missed the deadline is awaited to count what it cost.
  if (flags.shadow) await pendingB?.catch(() => undefined);
  extra += log.costMicros.judge;
  addDailySpend(extra);
  logChoice(OWNER_RULES_VERSION, log, { defectsA: detectDefects(featuresA).map((d) => d.code), costMicros: { B: extra - log.costMicros.judge, judge: log.costMicros.judge }, shadow: flags.shadow, ...(flags.ranker !== "off" ? { ranker: `${flags.ranker}:${RANKER_VERSION}` } : {}) });
  if (ctx.userId) await storeChoice(choiceRow({ id: ctx.eventId, userId: ctx.userId, rulesVersion: OWNER_RULES_VERSION, shadow: flags.shadow, costMicros: extra, log, candidates: all }));
  observer?.({ candidates: all.map((c) => ({ label: c.label, features: c.features, defects: detectDefects(c.features).map((d) => d.code) })), log, winner: winner.label, extraMicros: extra });
  return { action: flags.shadow ? ctx.action : winner.payload, extraMicros: extra };
}
