import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { callAnthropic } from "@/lib/llm/providers/anthropic";
import { JEV_DEFAULT_URL } from "@/lib/llm/providers/jev";

import { ALL_JUDGES, benchJudge, conditions, createJevClient, JEV_SUBCAP_USD, loadPairs, MAX_CAP_USD, newSpend, planText, renderSummary, runJudge, type JudgeId, type JudgeRun } from "./judge-bench";

// Opt-in and PAID (Jev + Anthropic Haiku). Run only with the owner's explicit yes, after reading the printed plan:
//   env -u OPENAI_API_KEY RUN_LIVE_JUDGE_BENCH=1 JUDGE_BENCH_CAP_USD=2.5 JUDGE_BENCH_JUDGES=jev-j0,jev-j1,jev-j2,haiku JEV_KEY=... npx vitest run tests/llm-eval/judge-bench-live.test.ts
// JEV_KEY is read from the environment only. The shared test setup removes provider keys, so ANTHROPIC_API_KEY is
// reloaded from .env.local for this explicit opt-in. Answers are cached under tests/llm-eval/judge-bench/cache, so a
// re-run or a resume never pays twice.
const optIn = process.env.RUN_LIVE_JUDGE_BENCH === "1";
const jevKey = process.env.JEV_KEY;
if (optIn) {
  process.loadEnvFile(".env.local");
  if (jevKey === undefined) delete process.env.JEV_KEY; // never take the Jev key from a file
}
const capUsd = Number(process.env.JUDGE_BENCH_CAP_USD);
const ids = (process.env.JUDGE_BENCH_JUDGES ?? "").split(",").map((s) => s.trim()).filter(Boolean) as JudgeId[];
const live = optIn && Number.isFinite(capUsd) && capUsd > 0 && capUsd <= MAX_CAP_USD && ids.length > 0 && ids.every((i) => ALL_JUDGES.includes(i));

describe.skipIf(!live)("live judge benchmark (paid)", () => {
  it("runs the chosen judges over the frozen pairs under the hard cap", { timeout: 3_600_000 }, async () => {
    const needJev = ids.some((i) => i.startsWith("jev"));
    const needHaiku = ids.includes("haiku");
    expect(!needJev || Boolean(process.env.JEV_KEY)).toBe(true);
    expect(!needHaiku || Boolean(process.env.ANTHROPIC_API_KEY)).toBe(true);

    const conds = conditions(loadPairs());
    const plan = await planText(ids, conds, capUsd);
    console.log(plan.text);
    expect(plan.worstUsd).toBeLessThanOrEqual(capUsd * 1.2);

    // Only Anthropic and Jev may be reached over the network.
    const jevHost = new URL(process.env.JEV_URL || JEV_DEFAULT_URL).host;
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const host = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).host;
      if (host === "api.anthropic.com" || host === jevHost) return realFetch(input, init);
      return Promise.reject(new Error(`network blocked in the benchmark: ${host}`));
    });

    const spend = newSpend(capUsd);
    const jev = createJevClient({ capMicros: Math.min(spend.groups.jev.capMicros, JEV_SUBCAP_USD * 1e6), timeoutMs: 15_000 });
    const out = `tests/llm-eval/results/judge-bench-${new Date().toISOString().slice(0, 10)}.jsonl`;
    mkdirSync(dirname(out), { recursive: true });
    const runs: Record<string, JudgeRun> = {};
    try {
      for (const id of ids) {
        const run = await runJudge(benchJudge(id, { jev, call: callAnthropic, haikuModel: process.env.JUDGE_BENCH_HAIKU_MODEL }), conds, { spend });
        runs[id] = run;
        for (const row of run.rows) appendFileSync(out, `${JSON.stringify({ judge: id, ...row })}\n`);
        appendFileSync(out, `${JSON.stringify({ judge: id, summary: true, liveCalls: run.liveCalls, cacheHits: run.cacheHits, stopped: run.stopped ?? null, stopReason: run.stopReason ?? null, spentUsd: spend.total.spentMicros / 1e6, capUsd })}\n`);
        if (run.stopped === "billing") break; // owner's no-debt rule: a billing/credit error stops the whole run
      }
    } finally {
      vi.unstubAllGlobals();
      console.log(renderSummary(conds, runs));
    }
    expect(spend.total.spentMicros).toBeLessThanOrEqual(capUsd * 1e6 * 1.05);
  });
});
