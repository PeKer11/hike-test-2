import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { appendRow, requestForCase, SpendTracker } from "../llm-eval/jev-experiment-helpers";

describe("experiment helpers", () => {
  it("the spend tracker reaches its cap and reports what is left", () => {
    const t = new SpendTracker(8_000_000);
    t.add(7_900_000);
    expect(t.reached).toBe(false);
    t.add(100_000);
    expect(t.reached).toBe(true);
    expect(t.remainingMicros).toBe(0);
  });
  it("builds a fresh build request from a correction", () => {
    const r = requestForCase({ id: "C10", request_he: "x", context: { loop: true, exclude: ["park"], theme: "food+markets" }, defect: [], rules: [] }, { lat: 1, lng: 2 });
    expect(r).toMatchObject({ keep: [], pinnedIds: [], params: { endDistanceKm: 0, noRepeat: true }, preferredCategories: ["food", "shopping"], excludeCategories: ["park"] });
  });
  it("appends one JSON line per row, creating the folder", () => {
    const p = join(mkdtempSync(join(tmpdir(), "jev-")), "a", "r.jsonl");
    appendRow(p, { a: 1 });
    appendRow(p, { b: 2 });
    expect(readFileSync(p, "utf8")).toBe('{"a":1}\n{"b":2}\n');
  });
});
