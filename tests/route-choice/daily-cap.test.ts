import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UsageStore } from "@/lib/llm/budget";
import { memoryUsageStore } from "../helpers/usage-store";
import { BEST_OF_N_KEY, bestOfNDailyCap, setBestOfNCapStore } from "@/lib/route-choice/daily-cap";

const sharedStore = memoryUsageStore;

beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => undefined));
afterEach(() => setBestOfNCapStore(undefined));

describe("best-of-N daily cap in the persistent usage store", () => {
  it("holds across instances: a second instance sees what the first spent", async () => {
    const { store, rows } = sharedStore();
    const one = bestOfNDailyCap(store, 1);
    expect(await one.reserve(300_000)).toBe(true);
    await one.settle(900_000, 300_000);
    // A cold start: a fresh cap object, same store.
    const two = bestOfNDailyCap(store, 1);
    expect(await two.reserve(200_000)).toBe(false);
    expect([...rows.keys()][0]).toMatch(new RegExp(`^${BEST_OF_N_KEY}\\|\\d{4}-\\d{2}-\\d{2}$`));
    // The refused hold is refunded.
    expect([...rows.values()][0].cost).toBe(900_000);
  });
  it("concurrent builds see each other's hold", async () => {
    const { store } = sharedStore();
    const cap = bestOfNDailyCap(store, 0.5);
    expect(await cap.reserve(300_000)).toBe(true);
    expect(await cap.reserve(300_000)).toBe(false);
  });
  it("fails closed when the store is missing or down, whatever LLM_BUDGET_FAIL_OPEN says", async () => {
    vi.stubEnv("LLM_BUDGET_FAIL_OPEN", "1");
    expect(await bestOfNDailyCap(null, 1).reserve(0)).toBe(false);
    const down: UsageStore = { bump: async () => Promise.reject(new Error("down")) };
    expect(await bestOfNDailyCap(down, 1).reserve(0)).toBe(false);
    vi.unstubAllEnvs();
  });
  it("settle replaces the hold with the real cost and never throws", async () => {
    const { store, rows } = sharedStore();
    const cap = bestOfNDailyCap(store, 1);
    await cap.reserve(400_000);
    await cap.settle(50_000, 400_000);
    expect([...rows.values()][0].cost).toBe(50_000);
    const down: UsageStore = { bump: async () => Promise.reject(new Error("down")) };
    await expect(bestOfNDailyCap(down, 1).settle(1, 0)).resolves.toBeUndefined();
  });
  it("the test seam swaps the default store", async () => {
    const { store } = sharedStore();
    setBestOfNCapStore(store);
    expect(await bestOfNDailyCap(undefined, 1).reserve(0)).toBe(true);
    expect(store.bump).toHaveBeenCalled();
  });
});
