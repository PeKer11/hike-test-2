import { needsDeepThinking } from "./effort";
import { ceilingMicros } from "@/lib/llm/pricing";
import type { ProviderChoice } from "@/lib/llm/config";
import type { ReasoningEffort } from "@/lib/llm/types";
import type { AssistantState } from "./state";

/** The planning chat's two walker choices: which model ("regular" = today's), and how long it thinks ("auto" = today's). */
export type ChatModel = "regular" | "advanced";
export type ChatDepth = "auto" | "fast" | "deep" | "deepest";
export interface ChatChoice {
  model: ChatModel;
  depth: ChatDepth;
}

export const DEFAULT_CHAT_CHOICE: ChatChoice = { model: "regular", depth: "auto" };
export const ADVANCED_MODEL = "claude-opus-5-5";
const DEPTHS: ChatDepth[] = ["auto", "fast", "deep", "deepest"];
/** One turn's wait, for Advanced or Deep/Deepest (the route allows 120s). */
const LONG_TURN_TIMEOUT_MS = 110_000;

/** Whitelist: anything else is the default. */
export function parseChatChoice(model: unknown, depth: unknown): ChatChoice {
  return {
    model: model === "advanced" ? "advanced" : "regular",
    depth: DEPTHS.find((d) => d === depth) ?? "auto",
  };
}

export const isDefaultChoice = (c: ChatChoice) => c.model === "regular" && c.depth === "auto";

export interface TurnSetup extends ChatChoice {
  /** Output cap per tool-round call; undefined keeps the turn's own default. */
  maxOutputTokens?: number;
  /** The turn's clock; undefined keeps the turn's own default. */
  timeoutMs?: number;
  /** Most the turn may spend, in micro-dollars. */
  ceilingMicros: number;
}

/**
 * What the walker's choice changes about the request. Both choices apply only when the configured provider is Anthropic;
 * otherwise (and for guests) the default is used, which leaves every value exactly as it was before the choices existed.
 */
export function turnSetup(raw: ChatChoice, primaryProvider: string, env: Record<string, string | undefined> = process.env): TurnSetup {
  const c = primaryProvider === "anthropic" ? raw : DEFAULT_CHAT_CHOICE;
  const advanced = c.model === "advanced";
  const regularCeiling = ceilingMicros("ASSISTANT_TURN_CEILING_USD", 0.25, env);
  const maxOutputTokens = c.depth === "deepest" ? 12_000 : c.depth === "deep" ? 6_000 : advanced && c.depth === "auto" ? 4_000 : undefined;
  return {
    ...c,
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
    ...(advanced || c.depth === "deep" || c.depth === "deepest" ? { timeoutMs: LONG_TURN_TIMEOUT_MS } : {}),
    ceilingMicros: advanced ? ceilingMicros("ASSISTANT_ADVANCED_TURN_CEILING_USD", 1.25, env) : c.depth === "deepest" ? regularCeiling * 2 : regularCeiling,
  };
}

/** The model for one call: Advanced swaps in Opus on Anthropic only (a fallback provider keeps its own model). */
export function modelFor(setup: Pick<TurnSetup, "model">, choice: ProviderChoice): ProviderChoice {
  return setup.model === "advanced" && choice.provider === "anthropic" ? { ...choice, model: ADVANCED_MODEL } : choice;
}

const DEPTH_EFFORT: Record<Exclude<ChatDepth, "auto">, ReasoningEffort> = { fast: "low", deep: "high", deepest: "xhigh" };

/**
 * The effort for one call. Auto is the old logic (`resolved`, raised to high for a long or vague request unless ops pinned
 * an effort). A call that fell back to another provider never gets "xhigh": it is clamped to "high".
 */
export function effortForTurn(
  depth: ChatDepth,
  ctx: { provider: string; resolved: ReasoningEffort | undefined; message: string; state: Pick<AssistantState, "origin">; env?: Record<string, string | undefined> },
): ReasoningEffort | undefined {
  const env = ctx.env ?? process.env;
  if (depth === "auto") return ctx.provider === "anthropic" && !env.LLM_REASONING_EFFORT_T3 && needsDeepThinking(ctx.message, ctx.state) ? "high" : ctx.resolved;
  const effort = DEPTH_EFFORT[depth];
  return effort === "xhigh" && ctx.provider !== "anthropic" ? "high" : effort;
}

export const FALLBACK_LINE = {
  advanced: {
    he: "המודל המתקדם לא זמין כרגע במכסה היומית, עניתי במודל הרגיל.",
    en: "Advanced isn't available in today's allowance, so I answered with the regular model.",
  },
  deepest: {
    he: "העומק המרבי לא זמין כרגע במכסה היומית, עניתי בעומק רגיל.",
    en: "Deepest isn't available in today's allowance, so I answered at the normal depth.",
  },
} as const;
