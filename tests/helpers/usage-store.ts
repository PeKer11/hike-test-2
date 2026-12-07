import { vi } from "vitest";

import type { UsageStore } from "@/lib/llm/budget";

/** An in-memory llm_usage: one instance stands for the shared table every server instance sees. */
export function memoryUsageStore() {
  const rows = new Map<string, { calls: number; cost: number }>();
  const store: UsageStore = {
    bump: vi.fn(async (key: string, day: string, calls: number, cost: number) => {
      const k = `${key}|${day}`;
      const r = rows.get(k) ?? { calls: 0, cost: 0 };
      r.calls += calls;
      r.cost = Math.max(0, r.cost + cost);
      rows.set(k, r);
      return { callerCalls: r.calls, callerCostMicros: r.cost, globalCostMicros: r.cost };
    }),
  };
  return { store, rows };
}
