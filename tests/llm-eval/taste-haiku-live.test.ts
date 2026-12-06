import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { callAnthropic } from "@/lib/llm/providers/anthropic";

import { baselineOutcomes, BENCH_DIR, benchJudge, newSpend, runJudge, type Condition } from "./judge-bench";

// Opt-in and PAID (Haiku, at most 144 calls, cap $1): RUN_LIVE_TASTE=1. Answers are cached.
const live = process.env.RUN_LIVE_TASTE === "1";
if (live) process.loadEnvFile(".env.local");
const rows = (f: string) => readFileSync(`${BENCH_DIR}/${f}`, "utf8").trim().split("\n").map((l) => JSON.parse(l));

describe.skipIf(!live)("Haiku vs the owner's taste labels (paid)", () => {
  it("compares Haiku and the hand scorer with the labels", { timeout: 1_800_000 }, async () => {
    const picks = new Map(rows("taste-labels.v1.jsonl").map((r) => [r.pairId, r.pick]));
    const conds = rows("taste-pairs.v1.jsonl").map((p, index): Condition => ({ index, flags: "none", pair: { ...p, bucket: "T", truth: null } }));
    const run = await runJudge(benchJudge("haiku", { call: callAnthropic }), conds, { spend: newSpend(0.65) });
    const score = (outcomes: typeof run.outcomes) => {
      const c = { agree: 0, disagree: 0, noPick: 0 };
      for (const o of outcomes) {
        const owner = picks.get(o.pairId);
        if (owner !== "a" && owner !== "b") continue;
        if (o.winner === null) c.noPick++;
        else c[(o.winner === 0 ? "a" : "b") === owner ? "agree" : "disagree"]++;
      }
      return c;
    };
    process.stdout.write(`HAIKU ${JSON.stringify(score(run.outcomes))}\nHAND ${JSON.stringify(score(baselineOutcomes("hand", conds)))}\n`);
    process.stdout.write(`calls ${run.liveCalls} cost $${(run.outcomes.reduce((s, o) => s + o.costMicros, 0) / 1e6).toFixed(3)} stopped ${run.stopped ?? "no"} ${run.stopReason ?? ""}\n`);
    expect(run.stopped).toBeUndefined();
  });
});
