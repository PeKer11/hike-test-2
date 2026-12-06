import { describe, expect, it } from "vitest";

import { agreeBoth, decideA, decideB, type RawPair } from "@/lib/route-choice/decide";

// The 12-06 run (asked 90 min): candidate 0 = A, candidate 1 = B.
const RUN: Record<string, RawPair> = {
  C01: { permutation: [1, 0], probabilities: [{ TIE: 0.55, X: 0.44, Y: 0.01 }, { TIE: 0.61, X: 0.02, Y: 0.37 }] },
  C03: { permutation: [0, 1], probabilities: [{ TIE: 0.36, X: 0.14, Y: 0.5 }, { TIE: 0.45, X: 0.37, Y: 0.18 }] },
  C06: { permutation: [0, 1], probabilities: [{ TIE: 0.29, X: 0.32, Y: 0.39 }, { TIE: 0.4, X: 0.34, Y: 0.26 }] },
  C08: { permutation: [0, 1], probabilities: [{ TIE: 0.69, X: 0.3, Y: 0.01 }, { TIE: 0.65, X: 0.02, Y: 0.33 }] },
  C12: { permutation: [1, 0], probabilities: [{ TIE: 0.82, X: 0.07, Y: 0.11 }, { TIE: 0.64, X: 0.35, Y: 0.01 }] },
  C13: { permutation: [1, 0], probabilities: [{ TIE: 0.6, X: 0.36, Y: 0.04 }, { TIE: 0.62, X: 0.06, Y: 0.32 }] },
  C15: { permutation: [1, 0], probabilities: [{ TIE: 0.75, X: 0.03, Y: 0.22 }, { TIE: 0.56, X: 0.43, Y: 0.01 }] },
  C16: { permutation: [0, 1], probabilities: [{ TIE: 0.9, X: 0.02, Y: 0.08 }, { TIE: 0.82, X: 0.16, Y: 0.02 }] },
  C20: { permutation: [1, 0], probabilities: [{ TIE: 0.56, X: 0.32, Y: 0.12 }, { TIE: 0.7, X: 0.07, Y: 0.23 }] },
};
// The hand scorer's pick (closer to 90 min): A = 0, B = 1.
const HAND: Record<string, number> = { C01: 1, C03: 1, C06: 1, C08: 0, C12: 0, C13: 1, C15: 0, C16: 1, C20: 1 };

describe("decideA (today's rule)", () => {
  it("is a tie on all 9 pairs of the 12-06 run", () => {
    for (const raw of Object.values(RUN)) expect(decideA(raw)).toBeNull();
  });
  it("picks when both calls name the same walk with >= 0.4", () => {
    expect(decideA({ permutation: [0, 1], probabilities: [{ TIE: 0.1, X: 0.2, Y: 0.7 }, { TIE: 0.1, X: 0.6, Y: 0.3 }] })).toBe(1);
  });
  it("is a tie when both calls only like their first label", () => {
    expect(decideA({ permutation: [0, 1], probabilities: [{ TIE: 0, X: 0.9, Y: 0.1 }, { TIE: 0, X: 0.9, Y: 0.1 }] })).toBeNull();
  });
  it("is a tie for an empty or label-less answer", () => {
    expect(decideA({ permutation: [0, 1], probabilities: [{}, {}] })).toBeNull();
    expect(decideA({ permutation: [0, 1], probabilities: [{ Z: 1 }, { Z: 1 }] })).toBeNull();
  });
});

describe("decideB (R-b, delta 0.15, tau 0.8)", () => {
  it("without the abstain rule, is decisive on 8 of 9, all equal to the hand scorer (C06 is a tie)", () => {
    const out = Object.entries(RUN).map(([id, raw]) => [id, decideB(raw, { tau: 1.01 }).winner] as const);
    expect(out.filter(([, w]) => w === null).map(([id]) => id)).toEqual(["C06"]);
    for (const [id, w] of out) if (w !== null) expect(w).toBe(HAND[id]);
  });
  it("with tau 0.8, C16 abstains (mean P(TIE) 0.86) and the other 7 stay correct", () => {
    const out = Object.entries(RUN).map(([id, raw]) => [id, decideB(raw)] as const);
    expect(out.filter(([, d]) => d.winner === null).map(([id]) => id)).toEqual(["C06", "C16"]);
    expect(out.find(([id]) => id === "C16")?.[1].abstained).toBe(true);
    for (const [id, d] of out) if (d.winner !== null) expect(d.winner).toBe(HAND[id]);
  });
  it("is a tie when both calls are all TIE", () => {
    const d = decideB({ permutation: [0, 1], probabilities: [{ TIE: 1 }, { TIE: 1 }] });
    expect(d).toMatchObject({ winner: null, abstained: true, share: 0.5 });
  });
  it("treats missing labels as zero and does not need the probabilities to sum to 1", () => {
    // Candidate 1 is shown as Y then X; only the X/Y masses matter.
    const d = decideB({ permutation: [0, 1], probabilities: [{ Y: 0.2 }, { X: 0.3 }] });
    expect(d.winner).toBe(1);
    expect(d.share).toBe(1);
    expect(decideB({ permutation: [0, 1], probabilities: [{ X: 0.2 }, { Y: 0.3 }] }).winner).toBe(0);
  });
  it("is a tie when one call has no X/Y mass and the other is near even", () => {
    expect(decideB({ permutation: [0, 1], probabilities: [{}, { X: 0.5, Y: 0.5 }] }).winner).toBeNull();
  });
  it("respects delta", () => {
    const raw: RawPair = { permutation: [0, 1], probabilities: [{ X: 0.25, Y: 0.75 }, { X: 0.75, Y: 0.25 }] };
    expect(decideB(raw).winner).toBe(1);
    expect(decideB(raw, { delta: 0.3 }).winner).toBeNull();
  });
});

describe("agreeBoth", () => {
  it("maps labels back through the permutation and needs agreement", () => {
    expect(agreeBoth(["X", "Y"], [0, 1])).toBe(0);
    expect(agreeBoth(["X", "X"], [0, 1])).toBeNull();
    expect(agreeBoth(["X", "tie"], [0, 1])).toBeNull();
    expect(agreeBoth(["Y", "X"], [1, 0])).toBe(0);
  });
});
