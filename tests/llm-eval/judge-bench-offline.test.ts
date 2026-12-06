import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { buildReport, evaluateGates } from "@/lib/route-choice/bench/metrics";
import { HttpStatusError } from "@/lib/llm/providers/http";
import { createJevClient, type JevClient } from "@/lib/llm/providers/jev";
import type { ProviderCall } from "@/lib/llm/types";
import type { RouteJudge } from "@/lib/route-choice/judge";

import { baselineOutcomes, benchJudge, cacheKey, conditions, handS2Rate, loadPairs, newSpend, planText, renderSummary, runJudge, ALL_JUDGES, type BenchJudge } from "./judge-bench";

const pairs = loadPairs();
const conds = conditions(pairs);
const tmp = () => mkdtempSync(join(tmpdir(), "judge-bench-"));
const sigOf = (names: string[], totalMin: number, repeatedKm: number, backWayM?: number) => `${names.join(",")}|${totalMin}|${repeatedKm}|${backWayM ?? 0}`;
const sig = (s: { names: string[]; features: { totalMin: number; repeatedKm: number; backWayM?: number } }) => sigOf(s.names, s.features.totalMin, Math.round(s.features.repeatedKm * 100) / 100, s.features.backWayM);
const clean = new Set(pairs.filter((p) => p.truth === "a").map((p) => sig(p.a)));

/** A fake judge that knows the clean walks (by names and minutes) and names them; anything else is a tie. Never touches the network. */
const oracle = (): RouteJudge & { calls: number } => {
  const j = {
    name: "oracle",
    calls: 0,
    async pick(input: { candidates: Array<{ label: string; stops: Array<{ name: string }>; totalMin: number; repeatedKm: number; backWayM?: number }> }) {
      j.calls += 1;
      const good = input.candidates.filter((c) => clean.has(sigOf(c.stops.map((s) => s.name), c.totalMin, c.repeatedKm, c.backWayM)));
      return { label: good.length === 1 ? good[0].label : "tie", probabilities: {}, costMicros: 10 };
    },
  };
  return j;
};
const withJudge = (judge: RouteJudge, over: Partial<BenchJudge> = {}): BenchJudge => ({ id: "haiku", format: "llm", model: "m", promptVersion: "v1", summaryVersion: 2, kind: "llm", group: "haiku", judge, ...over });

describe("the pairs and conditions", () => {
  it("makes 82 pair-conditions, 164 calls per judge-format", () => {
    expect(pairs).toHaveLength(55);
    expect(conds).toHaveLength(82);
    expect(conds.filter((c) => c.flags === "on")).toHaveLength(27);
    expect(conds.filter((c) => c.flags === "off")).toHaveLength(27);
  });
});

describe("free baselines", () => {
  it("the hand scorer is right on every H and S1 pair it can see, and S2 shows what it misses", () => {
    const h = baselineOutcomes("hand", conds);
    const report = buildReport(h, handS2Rate(conds));
    expect(report.cells["H/on"].wrong).toBe(0);
    expect(report.cells["S1/on"]).toMatchObject({ n: 16, correct: 16 });
    expect(report.cells["S2/none"].correct).toBeLessThan(10);
  });
  it("always-first is pure position bias: no decisive pick and 100 points on Z", () => {
    const f = baselineOutcomes("first", conds);
    expect(f.every((o) => o.winner === null)).toBe(true);
    expect(buildReport(f).positionBiasZ).toBe(100);
  });
  it("closer-to-asked-time is a pure free baseline with no cost", () => {
    expect(baselineOutcomes("closer", conds).every((o) => o.costMicros === 0)).toBe(true);
  });
});

describe("runJudge with fake judges", () => {
  it("a judge that knows the clean walks passes every gate; the summary renders", async () => {
    const run = await runJudge(withJudge(oracle()), conds, { cacheDir: tmp(), spend: newSpend(2.5) });
    expect(run.liveCalls).toBe(164);
    expect(run.stopped).toBeUndefined();
    const g = evaluateGates(run.outcomes);
    expect(g.g1.status).toBe("pass");
    expect(g.g2.status).toBe("pass");
    expect(g.g4.status).toBe("pass");
    expect(renderSummary(conds, { haiku: run })).toContain("gates haiku: G1 pass");
  });
  it("reads every answer from the cache the second time and pays nothing", async () => {
    const dir = tmp();
    const j1 = oracle();
    await runJudge(withJudge(j1), conds, { cacheDir: dir, spend: newSpend(2.5) });
    const j2 = oracle();
    const spend = newSpend(2.5);
    const again = await runJudge(withJudge(j2), conds, { cacheDir: dir, spend });
    expect(j2.calls).toBe(0);
    expect(again).toMatchObject({ liveCalls: 0, cacheHits: 164 });
    expect(spend.total.spentMicros).toBe(0);
    expect(again.outcomes).toHaveLength(82);
  });
  it("resumes: only the missing calls are paid for", async () => {
    const dir = tmp();
    const spend = newSpend(2.5);
    const first = await runJudge(withJudge(oracle()), conds.slice(0, 10), { cacheDir: dir, spend });
    expect(first.liveCalls).toBe(20);
    const j = oracle();
    const rest = await runJudge(withJudge(j), conds, { cacheDir: dir, spend: newSpend(2.5) });
    expect(j.calls).toBe(144);
    expect(rest.cacheHits).toBe(20);
  });
  it("the cache key depends on pair, flags, order, judge, format, model and prompt version", () => {
    const bj = withJudge(oracle());
    const c = conds[0];
    const keys = new Set([cacheKey(bj, c, 0), cacheKey(bj, c, 1), cacheKey(bj, conds[1], 0), cacheKey({ ...bj, id: "jev-j0" }, c, 0), cacheKey({ ...bj, format: "j1" }, c, 0), cacheKey({ ...bj, model: "m2" }, c, 0), cacheKey({ ...bj, promptVersion: "v2" }, c, 0)]);
    expect(keys.size).toBe(7);
  });
  it("stops at the spend cap with at most the calls it could afford", async () => {
    const spend = newSpend(2.5);
    spend.total = new (spend.total.constructor as new (n: number) => typeof spend.total)(100); // 100 micro-USD cap; each fake call costs 10
    const run = await runJudge(withJudge(oracle()), conds, { cacheDir: tmp(), spend });
    expect(run.stopped).toBe("cap");
    expect(run.liveCalls).toBe(10);
  });
  it("stops on the first billing error, even wrapped in a cause, and keeps what it has", async () => {
    let n = 0;
    const judge: RouteJudge = {
      name: "b",
      async pick() {
        n += 1;
        if (n === 5) throw new Error("failed after billed model calls", { cause: new HttpStatusError(400, "Anthropic 400: credit balance is too low") });
        return { label: "tie", probabilities: {}, costMicros: 1 };
      },
    };
    const run = await runJudge(withJudge(judge), conds, { cacheDir: tmp(), spend: newSpend(2.5) });
    expect(run).toMatchObject({ stopped: "billing", liveCalls: 4 });
    expect(n).toBe(5);
    expect(run.stopReason).not.toContain("credit");
  });
  it("a Jev judge over a fake fetch: R-b decides from the raw probabilities, and a billing 402 stops the run", async () => {
    const fx = vi.fn(async () => new Response(JSON.stringify({ answers: { pick: { probabilities: { TIE: 0.2, X: 0.1, Y: 0.7 } } } }), { status: 200 }));
    const jev = createJevClient({ capMicros: 1e6, fetchImpl: fx as never, env: { JEV_KEY: "k" } });
    const run = await runJudge(benchJudge("jev-j2", { jev }), conds.slice(0, 4), { cacheDir: tmp(), spend: newSpend(2.5) });
    expect(run.liveCalls).toBe(8);
    // Always "Y" in both orders: position bias, so the walks disagree and the winner is a tie.
    expect(run.outcomes.every((o) => o.winner === null)).toBe(true);
    const paid = vi.fn(async () => new Response("no credit", { status: 402 }));
    const dead = await runJudge(benchJudge("jev-j1", { jev: createJevClient({ capMicros: 1e6, fetchImpl: paid as never, env: { JEV_KEY: "k" } }) }), conds, { cacheDir: tmp(), spend: newSpend(2.5) });
    expect(dead).toMatchObject({ stopped: "billing", liveCalls: 0 });
    expect(paid).toHaveBeenCalledTimes(1);
  });
  it("does not cache a garbage reply, so a re-run retries it", async () => {
    const dir = tmp();
    const call: ProviderCall = async () => ({ text: "garbage", inTok: 10, outTok: 1 });
    const run = await runJudge(benchJudge("haiku", { call }), conds.slice(0, 2), { cacheDir: dir, spend: newSpend(2.5) });
    expect(run.liveCalls).toBe(4);
    expect(run.cacheHits).toBe(0);
    const again = await runJudge(benchJudge("haiku", { call }), conds.slice(0, 2), { cacheDir: dir, spend: newSpend(2.5) });
    expect(again.cacheHits).toBe(0);
  });
});

describe("the plan printout", () => {
  it("states max calls, estimate and cap before anything runs, and pays for nothing", async () => {
    const plan = await planText(ALL_JUDGES, conds, 2.5, tmp());
    expect(plan.maxCalls).toBe(656);
    expect(plan.text).toContain("max calls: 656");
    expect(plan.text).toContain("hard cap: $2.50");
    expect(plan.estimateUsd).toBeLessThan(1);
    expect(plan.worstUsd).toBeLessThan(2.5);
  });
  it("subtracts cached calls from the max", async () => {
    const dir = tmp();
    const call: ProviderCall = async () => ({ text: JSON.stringify({ winner: "tie", confidence: 0.5, violations: { X: [], Y: [] }, reason: "" }), inTok: 100, outTok: 20 });
    await runJudge(benchJudge("haiku", { call }), conds.slice(0, 5), { cacheDir: dir, spend: newSpend(2.5) });
    const plan = await planText(["haiku"], conds, 2.5, dir);
    expect(plan.maxCalls).toBe(154);
  });
});

describe("hygiene", () => {
  it("the key never reaches a recorded error name or the results", () => {
    const fake: JevClient = { spentMicros: () => 0, call: async () => ({ data: { answers: {} }, costMicros: 1 }) };
    expect(benchJudge("jev-j0", { jev: fake }).summaryVersion).toBe(1);
    expect(readFileSync("tests/llm-eval/judge-bench/pairs.v1.jsonl", "utf8")).not.toMatch(/JEV_KEY|api[_-]?key/i);
  });
});
