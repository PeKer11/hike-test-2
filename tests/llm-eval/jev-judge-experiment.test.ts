import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { START } from "./jev-experiment.fixtures";
import { appendRow, requestForCase, SpendTracker, type Correction } from "./jev-experiment-helpers";

// No network except Sonnet (Anthropic) and Jev: places, router, boundaries and map data are fixtures.
vi.mock("@/lib/api/google-places-client", async (orig) => {
  const fx = await import("./jev-experiment.fixtures");
  return {
    ...(await orig<typeof import("@/lib/api/google-places-client")>()),
    searchTextPlaces: vi.fn(async () => []),
    searchNearbyPlaces: vi.fn(async (cat: string) => fx.fixturePlaces(cat)),
    searchNearbyTypes: vi.fn(async () => fx.fixturePlaces()),
  };
});
vi.mock("@/lib/walk/ors-route", async () => {
  const fx = await import("./jev-experiment.fixtures");
  return { isRouteCached: () => false, routeDetail: () => undefined, joinRouteDetail: () => undefined, orsRoute: async (w: Array<{ lat: number; lng: number }>) => fx.bentRoute(w) };
});
vi.mock("@/lib/api/ors-client", () => ({
  getMatrix: vi.fn(async () => {
    throw new Error("no router in the experiment");
  }),
  getDirections: vi.fn(async () => {
    throw new Error("no router in the experiment");
  }),
}));
vi.mock("@/lib/walk/forbidden-ways", async (orig) => ({ ...(await orig<typeof import("@/lib/walk/forbidden-ways")>()), fetchForbiddenWays: vi.fn(async () => []) }));
vi.mock("@/lib/walk/town-boundary", () => ({ fetchTownArea: vi.fn(async () => null), fetchTownFootprint: vi.fn(async () => null), fetchTownBoundary: vi.fn(async () => null) }));

import { setBestOfNObserver, type BestOfNEvent } from "@/lib/ai-builder/best-of-n";
import { runAiBuild } from "@/lib/ai-builder/run";
import { estimateCostMicros } from "@/lib/llm/pricing";
import { toolCallFor } from "@/lib/llm/providers/anthropic-tools";
import { resetRouteChoiceState } from "@/lib/route-choice/flags";

// Opt-in and PAID (Sonnet + Jev). Run only with the owner's explicit yes:
//   env -u OPENAI_API_KEY RUN_LIVE_JEV_EXPERIMENT=1 JEV_KEY=... npx vitest run tests/llm-eval/jev-judge-experiment.test.ts
// JEV_KEY is read from the environment only (never from a file in this repo). The shared test setup removes provider
// keys, so ANTHROPIC_API_KEY is reloaded from .env.local for this explicit opt-in.
const optIn = process.env.RUN_LIVE_JEV_EXPERIMENT === "1";
const jevKey = process.env.JEV_KEY;
if (optIn) {
  process.loadEnvFile(".env.local");
  if (jevKey === undefined) delete process.env.JEV_KEY; // never take the Jev key from a file
}
const live = Boolean(optIn && process.env.ANTHROPIC_API_KEY && process.env.JEV_KEY);

/** Hard cap for the whole run, USD: Sonnet (existing metering) + the Jev estimate. The run aborts when it is reached. */
const RUN_CAP_USD = 8;
const MODEL = "claude-sonnet-5-5";
const USER = "jev-experiment";

describe.skipIf(!live)("live Jev judge experiment: A (Sonnet), B (Sonnet alternative), C (detectors' variant), Jev picks", () => {
  it("runs the 23 correction cases under a hard $8 cap and writes the results", { timeout: 3_600_000 }, async () => {
    const cases = readFileSync("tests/llm-eval/corrections.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l) as Correction);
    expect(cases).toHaveLength(23);
    const out = `tests/llm-eval/results/jev-experiment-${new Date().toISOString().slice(0, 10)}.jsonl`;
    const spend = new SpendTracker(RUN_CAP_USD * 1_000_000);

    // Shadow mode: the pipeline runs and is observed, A is always what the build returns.
    vi.stubEnv("ROUTE_BEST_OF_N", "1");
    vi.stubEnv("ROUTE_BEST_OF_N_SHADOW", "1");
    vi.stubEnv("ROUTE_BEST_OF_N_USERS", USER);
    vi.stubEnv("ROUTE_BEST_OF_N_DAILY_USD", String(RUN_CAP_USD));
    vi.stubEnv("ROUTE_JUDGE_MODEL", "jev");
    resetRouteChoiceState();

    // Only Anthropic and Jev may be reached over the network.
    const jevHost = new URL(process.env.JEV_URL || "https://api.typesafe.ai/v1/systemone").host;
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const host = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).host;
      if (host === "api.anthropic.com" || host === jevHost) return realFetch(input, init);
      return Promise.reject(new Error(`network blocked in the experiment: ${host}`));
    });

    const anthropic = toolCallFor("anthropic");
    const metered: typeof anthropic = async (req) => {
      if (spend.reached) throw new Error("experiment spend cap reached");
      const res = await anthropic(req);
      spend.add(estimateCostMicros(MODEL, res.inTok, res.outTok));
      return res;
    };

    let event: BestOfNEvent | null = null;
    setBestOfNObserver((e) => {
      event = e;
      spend.add(e.log.costMicros.judge); // the Sonnet part of B is already counted by `metered`
    });

    let aborted = false;
    try {
      for (const c of cases) {
        if (spend.reached) {
          aborted = true;
          break;
        }
        event = null;
        const base = { id: c.id, defect: c.defect, rules: c.rules };
        try {
          const ceiling = Math.min(400_000, spend.remainingMicros);
          await runAiBuild(requestForCase(c, START) as never, { provider: "anthropic", model: MODEL } as never, "high", metered as never, undefined, ceiling, { userId: USER });
        } catch (err) {
          const cause = (err as { cause?: unknown }).cause;
          appendRow(out, { ...base, error: (err as Error).name, cause: String((cause as Error)?.message ?? cause ?? (err as Error).message).slice(0, 300), spentUsd: spend.spentMicros / 1e6 });
          // Owner's no-debt rule: a billing/credit error stops the whole run.
          if (/credit|billing|balance|quota|payment|402/i.test(`${(err as Error).message} ${(cause as Error)?.message ?? cause ?? ""}`)) {
            aborted = true;
            break;
          }
          continue;
        }
        const e = event as BestOfNEvent | null;
        if (!e) {
          appendRow(out, { ...base, note: "no best-of-N event (only A was built, or the pipeline was skipped)", spentUsd: spend.spentMicros / 1e6 });
          continue;
        }
        const wanted = new Set(c.defect);
        appendRow(out, {
          ...base,
          candidates: e.candidates.map((k) => ({ label: k.label, kinds: k.features.stops.map((s) => s.category), totalMin: k.features.totalMin, km: k.features.km, repeatedKm: k.features.repeatedKm, defects: k.defects, avoidsOwnersDefect: !k.defects.some((d) => wanted.has(d)) })),
          dropped: e.log.dropped,
          jevPick: e.winner,
          fallbackUsed: e.log.fallbackUsed,
          swapConsistent: e.log.fallbackUsed === "none",
          permutation: e.log.permutation,
          probabilities: e.log.probabilities,
          spentUsd: spend.spentMicros / 1e6,
        });
      }
    } finally {
      appendRow(out, { summary: true, cases: cases.length, aborted: aborted || spend.reached, spentUsd: spend.spentMicros / 1e6, capUsd: RUN_CAP_USD });
      setBestOfNObserver(null);
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
    expect(spend.spentMicros).toBeLessThanOrEqual(spend.capMicros + 450_000); // one in-flight build may finish past the cap
  });
});
