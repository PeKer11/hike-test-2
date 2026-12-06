import { beforeEach, describe, expect, it } from "vitest";

import { addDailySpend, bestOfNAllowed, dailyCapReached, resetRouteChoiceState, routeChoiceFlags } from "@/lib/route-choice/flags";

beforeEach(resetRouteChoiceState);

describe("route-choice flags", () => {
  it("are all off by default", () => {
    const f = routeChoiceFlags({});
    expect(f.enabled).toBe(false);
    expect(f.shadow).toBe(false);
    expect(f.users).toEqual([]);
    expect(bestOfNAllowed(f, "u1")).toBe(false);
  });
  it("needs the flag AND a listed user (an empty list is nobody)", () => {
    expect(bestOfNAllowed(routeChoiceFlags({ ROUTE_BEST_OF_N: "1" }), "u1")).toBe(false);
    const f = routeChoiceFlags({ ROUTE_BEST_OF_N: "1", ROUTE_BEST_OF_N_USERS: "u1, u2" });
    expect(bestOfNAllowed(f, "u2")).toBe(true);
    expect(bestOfNAllowed(f, "u3")).toBe(false);
    expect(bestOfNAllowed(f, undefined)).toBe(false);
  });
  it("reads the judge and cost knobs, with the plan's defaults", () => {
    const f = routeChoiceFlags({ ROUTE_JUDGE_MODEL: "none" });
    expect(f).toMatchObject({ judge: "none", judgeCeilingUsd: 0.03, judgeTimeoutMs: 10_000, deadlineMs: 25_000, dailyUsd: 1, n: 3 });
    expect(routeChoiceFlags({}).judge).toBe("none");
  });
  it("the daily cap turns best-of-N off once reached", () => {
    const f = routeChoiceFlags({ ROUTE_BEST_OF_N_DAILY_USD: "0.5" });
    addDailySpend(400_000);
    expect(dailyCapReached(f)).toBe(false);
    addDailySpend(100_000);
    expect(dailyCapReached(f)).toBe(true);
  });
});
