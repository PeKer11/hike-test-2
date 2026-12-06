import { describe, expect, it } from "vitest";

import { judgeStateText, judgeWithSwap } from "@/lib/route-choice/judge";
import type { JudgeSummary } from "@/lib/route-choice/summary";
import { summarize } from "@/lib/route-choice/summary";

import { INJECTION_PAYLOADS, MARKER } from "../fixtures/injection-payloads";
import { cand, fakeJudge } from "./helpers";

const sum = (label: string, id: string): JudgeSummary => ({ label, stops: [{ kind: "park", name: id, asked: false, pinned: false }], totalMin: 50, km: 3, endGapM: 0, repeatedKm: 0, verdict: [], flags: [] });
const three = [sum("A", "a"), sum("B", "b"), sum("C", "c")];

describe("judgeWithSwap", () => {
  it("counts a winner only when both orders agree, mapped back through the permutation", async () => {
    // The judge always prefers the candidate whose stop is "b", whatever label it carries.
    const j = { name: "f", calls: 0, async pick(i: { candidates: JudgeSummary[] }) { j.calls += 1; return { label: i.candidates.find((c) => c.stops[0].name === "b")!.label, probabilities: {}, costMicros: 5 }; } };
    const r = await judgeWithSwap(j, three, {}, { order: [2, 0, 1] });
    expect(r.winner).toBe(1);
    expect(r.permutation).toEqual([2, 0, 1]);
    expect(j.calls).toBe(2);
    expect(r.costMicros).toBe(10);
  });
  it("is a tie when the judge just likes the first position (position bias)", async () => {
    const r = await judgeWithSwap(fakeJudge(() => "X"), three, {}, { order: [0, 1, 2] });
    expect(r.winner).toBeNull();
  });
  it("is a tie when the judge says tie either time", async () => {
    expect((await judgeWithSwap(fakeJudge((_l, n) => (n === 1 ? "X" : "tie")), three, {})).winner).toBeNull();
  });
  it("shows the judge fresh labels each call and never the original ones twice in a row", async () => {
    const seen: string[][] = [];
    const j = { name: "f", async pick(i: { candidates: JudgeSummary[] }) { seen.push(i.candidates.map((c) => c.stops[0].name)); return { label: "tie", probabilities: {}, costMicros: 0 }; } };
    await judgeWithSwap(j, three, {}, { order: [0, 1, 2] });
    expect(seen).toEqual([["a", "b", "c"], ["c", "b", "a"]]);
  });
});

describe("what the judge is sent", () => {
  it("has no coordinates, ids, origin or model prose; lodging is <destination>", () => {
    const c = cand("B", ["h1", "p2"]);
    c.features.stops[0].lodging = true;
    const s = summarize("X", c.features, ["Hotel Secret Name", "Gan"], []);
    const text = JSON.stringify(s);
    expect(text).not.toContain("Hotel Secret Name");
    expect(text).toContain("<destination>");
    expect(text).not.toMatch(/lat|lng|coordinates|"id"|why/);
  });
  it("keeps a hostile place name inside the data fence", () => {
    for (const payload of Object.values(INJECTION_PAYLOADS)) {
      const c = cand("A", ["p1"]);
      const text = judgeStateText({ rules: "R", request: {}, candidates: [summarize("X", c.features, [payload], [])] });
      const inside = text.slice(text.indexOf("<data"), text.lastIndexOf("</data>") + 7);
      expect(text.replace(inside, "")).not.toContain(MARKER);
      expect((text.match(/<\/data>/g) ?? []).length).toBe(1);
    }
  });
});
