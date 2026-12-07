import { createSupabaseUsageStore, utcDay, type UsageStore } from "@/lib/llm/budget";

/**
 * Best-of-N's extra spend (B + judge) per UTC day, in the shared llm_usage store, so $ROUTE_BEST_OF_N_DAILY_USD
 * holds across server instances and cold starts. The same rows also feed the global daily total, so this spend
 * counts there twice (once here, once in the walker's turn): stricter, never looser.
 */
export const BEST_OF_N_KEY = "route:best-of-n";

export interface BestOfNDailyCap {
  /** Holds `holdMicros` up front; false (nothing held) when the day's cap would be passed or the store is missing or down. */
  reserve(holdMicros: number): Promise<boolean>;
  /** Replaces the hold with the real cost. Never throws. */
  settle(costMicros: number, holdMicros: number): Promise<void>;
}

let storeOverride: UsageStore | null | undefined;
/** Test seam: undefined restores the Supabase store. */
export function setBestOfNCapStore(store: UsageStore | null | undefined): void {
  storeOverride = store;
}

/** Fails closed: with no store, best-of-N does not run, whatever LLM_BUDGET_FAIL_OPEN says. */
export function bestOfNDailyCap(store: UsageStore | null | undefined, dailyUsd: number, now: () => Date = () => new Date()): BestOfNDailyCap {
  const s = store !== undefined ? store : storeOverride !== undefined ? storeOverride : createSupabaseUsageStore();
  const capMicros = Math.round(dailyUsd * 1_000_000);
  return {
    async reserve(holdMicros) {
      if (!s) {
        console.warn("[route-choice] no usage store: best-of-N is off (fail closed).");
        return false;
      }
      const hold = Math.max(0, Math.round(holdMicros));
      const day = utcDay(now());
      try {
        const t = await s.bump(BEST_OF_N_KEY, day, 1, hold);
        if (t.callerCostMicros <= capMicros && t.callerCostMicros - hold < capMicros) return true;
        if (hold > 0) await s.bump(BEST_OF_N_KEY, day, 0, -hold).catch(() => undefined);
        return false;
      } catch (error) {
        console.warn("[route-choice] usage store unavailable: best-of-N is off (fail closed).", error);
        return false;
      }
    },
    async settle(costMicros, holdMicros) {
      const delta = Math.round(costMicros) - Math.max(0, Math.round(holdMicros));
      if (!s || delta === 0) return;
      await s.bump(BEST_OF_N_KEY, utcDay(now()), 0, delta).catch((error) => console.warn("[route-choice] best-of-N settle failed.", error));
    },
  };
}
