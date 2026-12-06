import { describe, expect, it } from "vitest";
import { estimateCostMicros, knownModels } from "@/lib/llm/pricing";

describe("estimateCostMicros", () => {
  it("prices a known model at its list rate", () => {
    expect(estimateCostMicros("gpt-6-luna", 1_000_000, 1_000_000)).toBe(600_000);
  });

  it("prices unknown or dated ids at least as high as the dearest known model", () => {
    const dearest = estimateCostMicros("claude-sonnet-5-5", 1000, 1000);
    expect(estimateCostMicros("claude-sonnet-5-5-20261001", 1000, 1000)).toBeGreaterThanOrEqual(dearest);
    expect(estimateCostMicros("typo-model", 1000, 1000)).toBeGreaterThanOrEqual(dearest);
  });

  it("knows gpt-6.1-sol", () => {
    expect(estimateCostMicros("gpt-6.1-sol", 1_000_000, 0)).toBe(2_000_000);
  });
});

describe("estimateCostMicros: judge models", () => {
  it("prices gemini-3.1-pro and never prices an unknown id below every known one", () => {
    expect(estimateCostMicros("gemini-3.1-pro", 0, 1_000_000)).toBe(12_000_000);
    const unknown = estimateCostMicros("some-new-model", 1_000_000, 1_000_000);
    for (const m of knownModels()) expect(unknown).toBeGreaterThanOrEqual(estimateCostMicros(m, 1_000_000, 1_000_000));
    expect(unknown).toBeGreaterThanOrEqual(30_000_000);
  });
});
