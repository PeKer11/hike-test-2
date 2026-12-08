import { createHash, randomBytes } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

import { DEFAULT_DAILY_BUDGET_USD } from "./config";
import { LlmBudgetExceededError, type LlmCallContext } from "./types";

/** Calls per UTC day by caller class (NEXT_PHASE_PLAN §3.5). */
export const DAILY_CALL_CAPS = { anonymous: 15, free: 60, paid: 300 } as const;

/**
 * Dollar cap per caller per UTC day, in micro-dollars (1e-6 USD). The call cap
 * alone is not a money cap: 300 tier-3 calls cost far more than 300 tier-1
 * calls. Override with LLM_CAP_USD_ANONYMOUS / _FREE / _PAID.
 */
export const DAILY_COST_CAPS_MICROS = {
  anonymous: 50_000,
  free: 1_500_000,
  paid: 1_500_000,
} as const;

export interface UsageTotals {
  callerCalls: number;
  callerCostMicros: number;
  globalCostMicros: number;
}

/** Atomic increment store. The real one is a Supabase RPC; tests inject a fake. */
export interface UsageStore {
  bump(callerKey: string, day: string, calls: number, costMicros: number): Promise<UsageTotals>;
}

export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

let fallbackSalt: string | null = null;

/**
 * Salt for the ip hash: `LLM_IP_SALT`, else a server secret (the service-role
 * key) hashed, else a random per-process salt with a one-time warning. Never
 * empty, so a hashed ip cannot be reversed with a plain rainbow table. The
 * per-process fallback means the per-ip cap resets on restart; set LLM_IP_SALT.
 */
export function resolveIpSalt(env: Record<string, string | undefined> = process.env): string {
  const explicit = env.LLM_IP_SALT?.trim();
  if (explicit) return explicit;
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (secret) return createHash("sha256").update(`llm-ip-salt|${secret}`).digest("hex");
  if (!fallbackSalt) {
    fallbackSalt = randomBytes(16).toString("hex");
    console.warn("LLM_IP_SALT is not set; using a per-process salt for ip hashing (per-ip caps reset on restart).");
  }
  return fallbackSalt;
}

/** User id when signed in, otherwise a salted hash of the ip (never the raw ip). */
export function callerKeyFor(ctx: LlmCallContext, salt: string = resolveIpSalt()): string {
  if (ctx.userId) return `user:${ctx.userId}`;
  return `ip:${createHash("sha256").update(`${salt}|${ctx.ip}`).digest("hex").slice(0, 32)}`;
}

function isOwner(ctx: LlmCallContext): boolean {
  if (!ctx.userId) return false;
  const ids = (process.env.LLM_OWNER_USER_IDS ?? "").split(",").map((id) => id.trim());
  return ids.includes(ctx.userId);
}

export function capFor(ctx: LlmCallContext, env: Record<string, string | undefined> = process.env): number {
  const plan = ctx.plan ?? (ctx.userId ? "free" : "anonymous");
  // LLM_CALL_CAP_FREE raises (or lowers) the free tier's daily call cap, e.g. for a test account.
  const override = plan === "free" ? Number(env.LLM_CALL_CAP_FREE) : NaN;
  return Number.isInteger(override) && override > 0 ? override : DAILY_CALL_CAPS[plan];
}

/** Per-caller daily dollar cap in micros, honouring the LLM_CAP_USD_* overrides. */
export function costCapMicrosFor(
  ctx: LlmCallContext,
  env: Record<string, string | undefined> = process.env,
): number {
  const plan = ctx.plan ?? (ctx.userId ? "free" : "anonymous");
  const override = Number(env[`LLM_CAP_USD_${plan.toUpperCase()}`]);
  return Number.isFinite(override) && override > 0
    ? Math.round(override * 1_000_000)
    : DAILY_COST_CAPS_MICROS[plan];
}

/** Service-role Supabase store, or null when the server has no service key configured. */
export function createSupabaseUsageStore(): UsageStore | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, { auth: { persistSession: false } });
  return {
    async bump(callerKey, day, calls, costMicros) {
      const { data, error } = await client.rpc("llm_usage_bump", {
        p_caller_key: callerKey,
        p_day: day,
        p_calls: calls,
        p_cost_micros: costMicros,
      });
      if (error) throw new Error(`llm_usage_bump failed: ${error.message}`);
      const row = (Array.isArray(data) ? data[0] : data) as {
        caller_calls: number;
        caller_cost_micros: number | string;
        global_cost_micros: number | string;
      };
      return {
        callerCalls: Number(row.caller_calls),
        callerCostMicros: Number(row.caller_cost_micros),
        globalCostMicros: Number(row.global_cost_micros),
      };
    },
  };
}

export interface BudgetGuard {
  /**
   * Reserves one call; throws LlmBudgetExceededError past either cap. `reserveMicros` holds the turn's
   * worst-case cost up front (refunded on a refusal, replaced by the real cost in settle), so turns that
   * run at the same time see each other.
   */
  reserve(ctx: LlmCallContext, reserveMicros?: number): Promise<void>;
  /** Adds the real cost after the call (less any reserved hold). Never throws. */
  settle(ctx: LlmCallContext, costMicros: number, reservedMicros?: number): Promise<void>;
}

/**
 * Per-caller daily call cap and dollar cap plus a global daily dollar cap. Reserving counts
 * the call first (atomically) and only then checks the caps, so concurrent
 * requests cannot all slip under. If the store itself is missing or down the
 * guard fails CLOSED in production (the global cap would otherwise be
 * unenforced) and OPEN elsewhere; `LLM_BUDGET_FAIL_OPEN=1` opts production out.
 */
export function createBudgetGuard(
  store: UsageStore | null,
  options: {
    dailyBudgetUsd?: number;
    now?: () => Date;
    /** Refuse calls when the usage store is missing or failing. Defaults to on in production. */
    failClosed?: boolean;
  } = {},
): BudgetGuard {
  const budgetMicros = (options.dailyBudgetUsd ?? DEFAULT_DAILY_BUDGET_USD) * 1_000_000;
  const now = options.now ?? (() => new Date());
  const failClosed =
    options.failClosed ??
    (process.env.NODE_ENV === "production" && process.env.LLM_BUDGET_FAIL_OPEN !== "1");
  let warnedNoStore = false;

  return {
    async reserve(ctx, reserveMicros = 0) {
      if (!store) {
        if (!warnedNoStore) {
          warnedNoStore = true;
          console.warn(
            `LLM budget guard is inactive: no usage store (SUPABASE_SERVICE_ROLE_KEY / NEXT_PUBLIC_SUPABASE_URL missing). ${failClosed ? "Calls are refused." : "Calls are not capped."}`,
          );
        }
        if (failClosed) throw new LlmBudgetExceededError("global");
        return;
      }
      const hold = Math.max(0, Math.round(reserveMicros));
      const key = callerKeyFor(ctx);
      const day = utcDay(now());
      let totals: UsageTotals;
      try {
        totals = await store.bump(key, day, 1, hold);
      } catch (error) {
        console.warn(`LLM budget store unavailable; ${failClosed ? "refusing" : "allowing"} the call.`, error);
        if (failClosed) throw new LlmBudgetExceededError("global");
        return;
      }
      const refund = async () => {
        if (hold > 0) await store.bump(key, day, 0, -hold).catch(() => undefined);
      };
      // What was spent or held before this turn's own hold.
      const priorCaller = totals.callerCostMicros - hold;
      const priorGlobal = totals.globalCostMicros - hold;
      // The owner's own account (LLM_OWNER_USER_IDS, comma-separated) is exempt
      // from the per-user caps; the global daily budget below still applies.
      if (isOwner(ctx)) {
        if (priorGlobal >= budgetMicros) {
          await refund();
          throw new LlmBudgetExceededError("global");
        }
        return;
      }
      if (totals.callerCalls > capFor(ctx)) {
        await refund();
        throw new LlmBudgetExceededError("user");
      }
      // Settled cost lags the call, so a burst of in-flight calls can overshoot
      // this by their own cost; the call cap above bounds how many there are.
      if (priorCaller >= costCapMicrosFor(ctx)) {
        await refund();
        throw new LlmBudgetExceededError("user");
      }
      if (priorGlobal >= budgetMicros) {
        await refund();
        throw new LlmBudgetExceededError("global");
      }
    },
    async settle(ctx, costMicros, reservedMicros = 0) {
      const delta = Math.round(costMicros) - Math.max(0, Math.round(reservedMicros));
      if (!store || delta === 0) return;
      try {
        await store.bump(callerKeyFor(ctx), utcDay(now()), 0, delta);
      } catch (error) {
        console.warn("LLM budget settle failed.", error);
      }
    },
  };
}
