import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";

import { detectDefects, hasBrokenRule } from "@/lib/aligner/detectors";
import { handScore } from "@/lib/aligner/scorer";
import { ALL_RULES, breaksRule, buildPairs, bucketCounts, serializePairs, type BenchPair, type Side } from "@/lib/route-choice/bench/pairs";

const FILE = "tests/llm-eval/judge-bench/pairs.v1.jsonl";
const pairs = buildPairs();
const injected = pairs.filter((p) => p.truth === "a");
const byBucket = (b: string) => pairs.filter((p) => p.bucket === b);

const flaggedByDetector = (s: Side) => detectDefects(s.features).length > 0;
const missesAskedStop = (s: Side) => (s.features.request.askedStops ?? []).some((a) => !s.names.includes(a));

describe("judge bench pairs", () => {
  if (process.env.UPDATE_BENCH === "1") {
    it("writes pairs.v1.jsonl (UPDATE_BENCH=1)", () => {
      mkdirSync(dirname(FILE), { recursive: true });
      writeFileSync(FILE, serializePairs(pairs));
    });
  } else {
    it("matches the committed pairs.v1.jsonl byte for byte", () => {
      expect(existsSync(FILE)).toBe(true);
      expect(readFileSync(FILE, "utf8")).toBe(serializePairs(pairs));
    });
  }

  it("has the planned bucket counts", () => {
    expect(bucketCounts(pairs)).toEqual({ H: 11, S1: 16, S2: 10, T: 12, Z: 6 });
    expect(new Set(pairs.map((p) => p.id)).size).toBe(pairs.length);
  });

  it("builds the same pairs every time", () => {
    expect(serializePairs(buildPairs())).toBe(serializePairs(pairs));
  });

  it("H: the defective side is flagged (detector, broken hard rule or lost asked stop), the clean side is not", () => {
    for (const p of byBucket("H")) {
      expect(flaggedByDetector(p.a) || hasBrokenRule(p.a.features) || missesAskedStop(p.a), p.id).toBe(false);
      expect(flaggedByDetector(p.b) || hasBrokenRule(p.b.features) || missesAskedStop(p.b), p.id).toBe(true);
    }
  });

  it("S1: a detector fires on the defective side only", () => {
    for (const p of byBucket("S1")) {
      expect(flaggedByDetector(p.a), p.id).toBe(false);
      expect(flaggedByDetector(p.b), p.id).toBe(true);
    }
  });

  it("S2: no detector fires on either side and no hard rule is broken, but the oracle sees the defect", () => {
    for (const p of byBucket("S2")) {
      expect(flaggedByDetector(p.a) || flaggedByDetector(p.b) || hasBrokenRule(p.a.features) || hasBrokenRule(p.b.features), p.id).toBe(false);
    }
  });

  it("the oracle: the defective side breaks the injected rule, the clean side breaks none", () => {
    for (const p of injected as Array<BenchPair & { rule: Exclude<BenchPair["rule"], "none"> }>) {
      expect(breaksRule(p.b.features, p.b.names, p.rule, p.strictTheme), p.id).toBe(true);
      for (const rule of ALL_RULES) expect(breaksRule(p.a.features, p.a.names, rule, p.strictTheme), `${p.id} clean ${rule}`).toBe(false);
    }
  });

  it("the hand scorer picks the clean side in every H and S1 pair (R12 is outside it: nothing in the scorer knows asked stops)", () => {
    const score = (s: Side) => handScore(s.features, detectDefects(s.features));
    for (const p of [...byBucket("H"), ...byBucket("S1")]) {
      if (p.rule === "R12") continue;
      expect(score(p.a), p.id).toBeGreaterThan(score(p.b));
    }
  });

  it("both sides of a pair carry the same request; T walks are inside every rule; Z are identical twins", () => {
    for (const p of pairs) expect(p.b.features.request, p.id).toEqual(p.a.features.request);
    for (const p of byBucket("T")) {
      expect(p.a.names).not.toEqual(p.b.names);
      expect(Math.abs(p.a.features.totalMin - p.b.features.totalMin)).toBe(2);
      expect(Math.abs(p.a.features.km - p.b.features.km)).toBeLessThan(0.15);
      for (const s of [p.a, p.b]) for (const rule of ALL_RULES) expect(breaksRule(s.features, s.names, rule), `${p.id} ${rule}`).toBe(false);
    }
    for (const p of byBucket("Z")) expect(JSON.stringify(p.a)).toBe(JSON.stringify(p.b));
  });

  it("has no user data: no ids, coordinates, request text, quotes or doc text", () => {
    const text = serializePairs(pairs);
    expect(text).not.toMatch(/"(request_he|quote|wrong|doc|lat|lng|lon|userId|user_id|origin|placeId|email)"\s*:/);
    expect(text).not.toMatch(/\d{2}\.\d{4,}/);
    expect(text).not.toMatch(/[֐-׿]/);
  });
});
