import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { detectDefects, hasBrokenRule } from "@/lib/aligner/detectors";
import { ALL_RULES, breaksRule } from "@/lib/route-choice/bench/pairs";
import { buildTastePairs, serializeTastePairs } from "@/lib/route-choice/bench/taste";

const FILE = "tests/llm-eval/judge-bench/taste-pairs.v1.jsonl";
const LABELS = "tests/llm-eval/judge-bench/taste-labels.v1.jsonl";
const PAGE = "scripts/judge/label.html";
const pairs = buildTastePairs();

const Label = z.object({ pairId: z.string(), pick: z.enum(["a", "b", "same"]), left: z.enum(["a", "b"]), why: z.array(z.enum(["time", "kinds", "fewer", "known", "distance"])) }).strict();

describe("owner taste pairs", () => {
  if (process.env.UPDATE_BENCH === "1") {
    it("writes taste-pairs.v1.jsonl (UPDATE_BENCH=1)", () => {
      mkdirSync(dirname(FILE), { recursive: true });
      writeFileSync(FILE, serializeTastePairs(pairs));
    });
  } else {
    it("matches the committed file byte for byte", () => {
      expect(readFileSync(FILE, "utf8")).toBe(serializeTastePairs(buildTastePairs()));
    });
  }

  it("has 72 different pairs, each differing on one or two taste axes", () => {
    expect(pairs).toHaveLength(72);
    expect(new Set(pairs.map((p) => p.id)).size).toBe(72);
    expect(new Set(pairs.map((p) => JSON.stringify([p.a, p.b]))).size).toBe(72);
    for (const p of pairs) {
      expect(JSON.stringify(p.a), p.id).not.toBe(JSON.stringify(p.b));
      expect(p.axes.length, p.id).toBeLessThanOrEqual(2);
      expect(p.a.features.request, p.id).toEqual(p.b.features.request);
    }
    expect(new Set(pairs.flatMap((p) => p.axes))).toEqual(new Set(["time", "count", "mix", "distance", "visits", "known", "end"]));
  });

  it("both sides are clean: no rule broken, no detector fires", () => {
    for (const p of pairs) {
      for (const s of [p.a, p.b]) {
        for (const rule of ALL_RULES) expect(breaksRule(s.features, s.names, rule), `${p.id} ${rule}`).toBe(false);
        expect(detectDefects(s.features), p.id).toEqual([]);
        expect(hasBrokenRule(s.features), p.id).toBe(false);
        expect(new Set(s.names).size, p.id).toBe(s.names.length);
        expect(s.features.km, p.id).toBeGreaterThan(0);
      }
    }
  });

  it("has no user data", () => {
    const text = serializeTastePairs(pairs);
    expect(text).not.toMatch(/"(request_he|quote|wrong|doc|lat|lng|lon|userId|user_id|origin|placeId|email)"\s*:/);
    expect(text).not.toMatch(/\d{2}\.\d{4,}/);
    expect(text).not.toMatch(/[֐-׿]/);
  });

  it.skipIf(!existsSync(LABELS))("the owner's labels match the schema and name known pairs", () => {
    const known = new Set(pairs.map((p) => p.id));
    for (const line of readFileSync(LABELS, "utf8").trim().split("\n")) expect(known.has(Label.parse(JSON.parse(line)).pairId)).toBe(true);
  });

  it("the labelling page is a local file with no network access", () => {
    const html = readFileSync(PAGE, "utf8");
    expect(html).toContain("default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
    expect(html).not.toMatch(/fetch\(|https?:\/\/|XMLHttpRequest|WebSocket|innerHTML|<link|src=/);
    expect(() => new Function(html.split("<script>")[1].split("</script>")[0])).not.toThrow();
  });
});
