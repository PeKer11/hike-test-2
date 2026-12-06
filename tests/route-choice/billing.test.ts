import { describe, expect, it } from "vitest";

import { BilledFailureError } from "@/lib/llm/types";
import { HttpStatusError } from "@/lib/llm/providers/http";
import { JevBillingError } from "@/lib/llm/providers/jev";
import { isBillingError } from "@/lib/route-choice/billing";

describe("isBillingError", () => {
  it("detects an Anthropic 400 credit balance error", () => {
    expect(isBillingError(new HttpStatusError(400, "Anthropic 400: Your credit balance is too low to access the API"))).toBe(true);
  });
  it("detects OpenAI insufficient_quota and Gemini RESOURCE_EXHAUSTED", () => {
    expect(isBillingError(new HttpStatusError(429, "OpenAI 429: insufficient_quota"))).toBe(true);
    expect(isBillingError(new Error("RESOURCE_EXHAUSTED"))).toBe(true);
  });
  it("detects a status 402 and JevBillingError", () => {
    expect(isBillingError(new HttpStatusError(402, "Payment Required"))).toBe(true);
    expect(isBillingError(new JevBillingError("Jev 402"))).toBe(true);
  });
  it("looks through the cause chain (BilledFailureError wrapping the real error)", () => {
    expect(isBillingError(new BilledFailureError(5, new HttpStatusError(400, "Anthropic 400: credit balance is too low")))).toBe(true);
    expect(isBillingError(new Error("a", { cause: new Error("b", { cause: new Error("c", { cause: new JevBillingError("x") }) }) }))).toBe(true);
  });
  it("is false for ordinary failures, and does not loop on a cyclic cause", () => {
    expect(isBillingError(new HttpStatusError(500, "Anthropic 500: overloaded"))).toBe(false);
    expect(isBillingError(new Error("schema failed"))).toBe(false);
    expect(isBillingError(undefined)).toBe(false);
    const e = new Error("x") as Error & { cause?: unknown };
    e.cause = e;
    expect(isBillingError(e)).toBe(false);
  });
});
