import { beforeEach, describe, expect, it, vi } from "vitest";

import { JevBillingError } from "@/lib/llm/providers/jev";
import { chooseRoute } from "@/lib/route-choice";
import { judgeDisabledToday, resetRouteChoiceState } from "@/lib/route-choice/flags";

import { cand, fakeJudge } from "./helpers";

beforeEach(() => {
  resetRouteChoiceState();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const a = cand("A", ["a1", "a2"]);
const run = (over: Partial<Parameters<typeof chooseRoute<string>>[0]> = {}) => chooseRoute<string>({ a, requiredIds: [], judge: null, ...over });

describe("chooseRoute", () => {
  it("with no alternatives, A wins and the judge is not asked", async () => {
    const j = fakeJudge(() => "X");
    const r = await run({ judge: j });
    expect(r.winner.label).toBe("A");
    expect(j.calls).toBe(0);
    expect(r.log.fallbackUsed).toBe("single");
  });
  it("drops an alternative that breaks a hard rule, loses a required stop, runs over time or copies A", async () => {
    const broken = cand("B", ["b1"], { rules: [{ rule: "loop", status: "not_met" }] });
    const lost = cand("C", ["c1"]);
    const j = fakeJudge(() => "X");
    let r = await run({ makeB: async () => broken, makeC: async () => lost, requiredIds: ["a1"], judge: j });
    expect(r.log.dropped).toEqual([{ label: "B", reason: "broken_rule" }, { label: "C", reason: "lost_required_stop" }]);
    expect(j.calls).toBe(0);
    expect(r.winner.label).toBe("A");
    r = await run({ makeB: async () => cand("B", ["b1"], { totalMin: 70 }), makeC: async () => cand("C", ["a1", "a2"]), judge: j });
    expect(r.log.dropped.map((d) => d.reason)).toEqual(["duplicate", "over_time"]);
  });
  it("asks the judge when two walks survive and returns its pick, with the cost logged", async () => {
    const b = cand("B", ["b1", "b2"]);
    const j = fakeJudge((labels) => labels.find((_l, i) => i === 0)!);
    // Judge always names position 1 -> tie; use a judge that names the walk B by its stops instead.
    const byStops = { name: "f", async pick(i: { candidates: Array<{ label: string; stops: Array<{ name: string }> }> }) { return { label: i.candidates.find((c) => c.stops[0].name === "Place b1")!.label, probabilities: {}, costMicros: 7 }; } };
    const r = await run({ makeB: async () => b, judge: byStops as never });
    expect(r.winner.label).toBe("B");
    expect(r.log.costMicros.judge).toBe(14);
    expect(r.log.permutation).toHaveLength(2);
    expect(j.calls).toBe(0);
  });
  it("a tie falls back to the hand scorer (the walk without the defect wins)", async () => {
    const bad = cand("A", ["a1"], { totalMin: 59 }, { askedMin: 60, excludeCategories: ["park"] });
    bad.features.stops[0].excluded = true;
    const good = cand("B", ["b1"], { totalMin: 58 }, { askedMin: 60 });
    const r = await chooseRoute<string>({ a: bad, makeB: async () => good, requiredIds: [], judge: fakeJudge(() => "tie") });
    expect(r.winner.label).toBe("B");
    expect(r.log.fallbackUsed).toBe("tie");
  });
  it("judge error, timeout or no judge: hand scorer, never a throw; a billing error switches the judge off for the day", async () => {
    const b = cand("B", ["b1"]);
    const boom = { name: "f", pick: async () => { throw new Error("down"); } };
    let r = await run({ makeB: async () => b, judge: boom as never });
    expect(r.log.fallbackUsed).toBe("judge_error");
    expect(["A", "B"]).toContain(r.winner.label);
    const broke = { name: "f", pick: async () => { throw new JevBillingError("402"); } };
    r = await run({ makeB: async () => b, judge: broke as never });
    expect(r.log.fallbackUsed).toBe("judge_error");
    expect(judgeDisabledToday()).toBe(true);
    r = await run({ makeB: async () => b });
    expect(r.log.fallbackUsed).toBe("no_judge");
  });
  it("skips the judge when its cost does not fit", async () => {
    const j = fakeJudge(() => "X");
    const r = await run({ makeB: async () => cand("B", ["b1"]), judge: j, judgeFits: () => false });
    expect(j.calls).toBe(0);
    expect(r.log.fallbackUsed).toBe("no_judge");
  });
  it("a generator that throws or is too slow is ignored", async () => {
    const r = await run({ makeB: async () => { throw new Error("x"); }, makeC: () => new Promise(() => undefined), deadlineMs: 20 });
    expect(r.winner.label).toBe("A");
    expect(r.log.n).toBe(1);
  });
  it("the log carries no names or coordinates", async () => {
    const r = await run({ makeB: async () => cand("B", ["b1"]), judge: fakeJudge(() => "X") });
    expect(JSON.stringify(r.log)).not.toMatch(/Place|lat|lng/);
  });
});
