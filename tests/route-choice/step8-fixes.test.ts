import { beforeEach, describe, expect, it, vi } from "vitest";

import { variantC } from "@/lib/aligner";
import { BilledFailureError } from "@/lib/llm/types";
import { chooseRoute } from "@/lib/route-choice";
import { bestOfNAllowed, judgeDisabledToday, resetRouteChoiceState, routeChoiceFlags } from "@/lib/route-choice/flags";

import { feat, stop } from "../aligner/helpers";
import { cand, fakeJudge } from "./helpers";

beforeEach(() => {
  resetRouteChoiceState();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const a = cand("A", ["a1", "a2"]);
const on = routeChoiceFlags({ ROUTE_BEST_OF_N: "1", ROUTE_BEST_OF_N_USERS: "u1" });

describe("ChoiceLog.generated", () => {
  it("records ok, a skip reason, a throw and a deadline", async () => {
    let r = await chooseRoute<string>({ a, requiredIds: [], judge: null, makeB: async () => ({ candidate: cand("B", ["b1"]) }), makeC: async () => ({ skip: "no_defect" }) });
    expect(r.log.generated).toEqual({ B: "ok", C: "no_defect" });
    r = await chooseRoute<string>({ a, requiredIds: [], judge: null, makeB: async () => { throw new TypeError("x"); }, makeC: () => new Promise(() => undefined), deadlineMs: 20 });
    expect(r.log.generated).toEqual({ B: "threw:TypeError", C: "deadline" });
  });
});

describe("billing stop", () => {
  const credit = () => new BilledFailureError(0, new Error("Anthropic 400: credit balance is too low"));
  it("a wrapped credit error from B switches best-of-N and the judge off, and the judge is not asked", async () => {
    const j = fakeJudge(() => "X");
    const r = await chooseRoute<string>({ a, requiredIds: [], judge: j, makeB: async () => { throw credit(); }, makeC: async () => ({ candidate: cand("C", ["c1"]) }) });
    expect(j.calls).toBe(0);
    expect(r.log.fallbackUsed).toBe("no_judge");
    expect(judgeDisabledToday()).toBe(true);
    expect(bestOfNAllowed(on, "u1")).toBe(false);
  });
  it("a credit error from the judge does the same", async () => {
    const judge = { name: "f", pick: async () => { throw credit(); } };
    await chooseRoute<string>({ a, requiredIds: [], judge, makeB: async () => ({ candidate: cand("B", ["b1"]) }) });
    expect(bestOfNAllowed(on, "u1")).toBe(false);
  });
  it("an ordinary error does not", async () => {
    await chooseRoute<string>({ a, requiredIds: [], judge: null, makeB: async () => { throw new Error("down"); } });
    expect(bestOfNAllowed(on, "u1")).toBe(true);
  });
});

describe("variant C replace stays time-aware", () => {
  const walk = feat([stop("a", "park", { visitMin: 25 }), stop("b", "food", { excluded: true, visitMin: 30 })], {}, {});
  it("skips a spare that stays longer than the stop it replaces", () => {
    const pool = [
      { id: "long", category: "museum", rating: 5, visitMin: 60 },
      { id: "short", category: "landmark", rating: 3, visitMin: 30 },
    ];
    expect(variantC(walk, pool)?.applied.stopIds).toEqual(["a", "short"]);
    expect(variantC(walk, pool.slice(0, 1))).toBeNull();
  });
});
