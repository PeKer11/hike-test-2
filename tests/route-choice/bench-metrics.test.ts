import { describe, expect, it } from "vitest";

import { buildReport, callPicks, evaluateGates, percentile, positionBias, swapConsistency, wilson, type Outcome } from "@/lib/route-choice/bench/metrics";

const o = (over: Partial<Outcome>): Outcome => ({ pairId: "p", bucket: "S1", flags: "on", truth: "a", winner: 0, costMicros: 100, ms: [10, 20], ...over });

describe("wilson", () => {
  it("matches hand-computed intervals", () => {
    const [lo, hi] = wilson(5, 10);
    expect(lo).toBeCloseTo(0.2366, 3);
    expect(hi).toBeCloseTo(0.7634, 3);
    expect(wilson(0, 0)).toEqual([0, 1]);
    expect(wilson(10, 10)[1]).toBe(1);
  });
});

describe("a hand-computed 6-pair set", () => {
  // perm [0,1]: call 1 X = clean, Y = bad; call 2 reversed: X = bad, Y = clean.
  const set: Outcome[] = [
    o({ pairId: "1", winner: 0, labels: ["X", "Y"], permutation: [0, 1] }), // correct, consistent
    o({ pairId: "2", winner: 1, labels: ["Y", "X"], permutation: [0, 1] }), // wrong, consistent
    o({ pairId: "3", winner: null, labels: ["X", "tie"], permutation: [0, 1] }), // tie, one decisive call, inconsistent
    o({ pairId: "4", winner: null, labels: ["tie", "tie"], permutation: [0, 1], ms: [30, 40] }), // tie, no decisive call
    o({ pairId: "5", bucket: "H", winner: 0, labels: ["Y", "X"], permutation: [1, 0] }), // correct, consistent
    o({ pairId: "6", bucket: "H", winner: 0, labels: ["X", "X"], permutation: [1, 0] }), // call 1 X = cand 1, call 2 X = cand 0: inconsistent
  ];
  it("maps labels through the permutation", () => {
    expect(callPicks(set[0])).toEqual([0, 0]);
    expect(callPicks(set[1])).toEqual([1, 1]);
    expect(callPicks(set[2])).toEqual([0, null]);
    expect(callPicks(set[5])).toEqual([1, 0]);
  });
  it("swap consistency counts only pairs with a decisive call", () => {
    expect(swapConsistency(set)).toMatchObject({ n: 5, consistent: 3, rate: 0.6 });
  });
  it("builds cells, percentiles and cost", () => {
    const r = buildReport(set);
    expect(r.cells["S1/on"]).toMatchObject({ n: 4, correct: 1, wrong: 1, tie: 2, decisive: 2, correctRate: 0.25 });
    expect(r.cells["H/on"]).toMatchObject({ n: 2, correct: 2, wrong: 0, correctRate: 1 });
    expect(r.usdPerCall).toBeCloseTo(600 / 12 / 1e6, 10); // 6 x 100 micros over 12 calls
    expect(r.p50Ms).toBe(20);
    expect(r.p95Ms).toBe(40);
  });
});

describe("percentile", () => {
  it("is nearest-rank", () => {
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4], 95)).toBe(4);
    expect(percentile([], 50)).toBeNull();
  });
});

describe("position bias on Z", () => {
  it("is |X - Y| over all calls, in points", () => {
    const z = [o({ bucket: "Z", truth: "none", winner: null, labels: ["X", "X"] }), o({ bucket: "Z", truth: "none", winner: null, labels: ["X", "tie"] }), o({ bucket: "Z", truth: "none", winner: null, labels: ["Y", "tie"] })];
    expect(positionBias(z)).toBeCloseTo((2 / 6) * 100, 6);
    expect(positionBias([])).toBeNull();
  });
});

describe("gates", () => {
  const pass = (n: number, over: Partial<Outcome>) => Array.from({ length: n }, (_, i) => o({ pairId: `${over.bucket}${over.flags}${i}`, labels: ["X", "Y"], permutation: [0, 1], ...over }));
  const good = [
    ...pass(11, { bucket: "H", flags: "on" }),
    ...pass(16, { bucket: "S1", flags: "on" }),
    ...pass(11, { bucket: "H", flags: "off" }),
    ...pass(16, { bucket: "S1", flags: "off" }),
    ...pass(10, { bucket: "S2", flags: "none" }),
    ...pass(6, { bucket: "Z", flags: "none", truth: "none", winner: null, labels: ["tie", "tie"] }),
  ];
  it("passes a perfect judge", () => {
    const g = evaluateGates(good);
    expect(g).toMatchObject({ overall: "pass", g1: { status: "pass", n: 27 }, g2: { status: "pass", n: 37 }, g3: { status: "pass" }, g4: { status: "pass", points: 0 } });
  });
  it("fails G1 on a single wrong H pick", () => {
    const bad = good.map((x, i) => (i === 0 ? { ...x, winner: 1 } : x));
    expect(evaluateGates(bad).g1).toMatchObject({ status: "fail", wrongOnH: 1 });
  });
  it("G2: 70-85% correct with at most one wrong is inconclusive; more than one wrong fails", () => {
    const withTies = (k: number) => {
      let left = k;
      return good.map((x) => (left > 0 && x.flags === "off" && x.bucket === "S1" ? (left--, { ...x, winner: null, labels: ["tie", "tie"] as [string, string] }) : x));
    };
    expect(evaluateGates(withTies(7)).g2).toMatchObject({ status: "inconclusive", correct: 30, n: 37 }); // 81%
    expect(evaluateGates(withTies(12)).g2.status).toBe("fail"); // 68%
    let wrongLeft = 2;
    const twoWrong = good.map((x) => (x.bucket === "S2" && wrongLeft-- > 0 ? { ...x, winner: 1 } : x));
    expect(evaluateGates(twoWrong).g2.status).toBe("fail");
  });
  it("fails G4 on a position-biased judge", () => {
    const biased = good.map((x) => (x.bucket === "Z" ? { ...x, labels: ["X", "X"] as [string, string] } : x));
    expect(evaluateGates(biased).g4).toMatchObject({ status: "fail", points: 100 });
  });
});
