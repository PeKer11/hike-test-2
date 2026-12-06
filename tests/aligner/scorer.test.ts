import { describe, expect, it } from "vitest";

import { detectDefects, handScore } from "@/lib/aligner";

import { feat, stop } from "./helpers";

const score = (f: ReturnType<typeof feat>) => handScore(f, detectDefects(f));

describe("handScore", () => {
  it("prefers a clean walk to one with an excluded stop, and an on-time walk to an overshoot", () => {
    const req = { askedMin: 30, excludeCategories: ["park"] };
    const clean = feat([stop("a", "food")], { totalMin: 30 }, req);
    expect(score(clean)).toBeGreaterThan(score(feat([stop("a", "park", { excluded: true })], { totalMin: 30 }, req)));
    expect(score(clean)).toBeGreaterThan(score(feat([stop("a", "food")], { totalMin: 69 }, req)));
  });
  it("is deterministic", () => {
    const f = feat([stop("a"), stop("b")], { totalMin: 40 }, { askedMin: 30 });
    expect(score(f)).toBe(score(f));
  });
});
