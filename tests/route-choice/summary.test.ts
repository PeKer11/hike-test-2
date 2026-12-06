import { describe, expect, it } from "vitest";

import { requestSummary, summarize, summaryLine } from "@/lib/route-choice/summary";

import { feat, stop } from "../aligner/helpers";
import { INJECTION_PAYLOADS, MARKER } from "../fixtures/injection-payloads";

const features = () =>
  feat(
    [stop("a", "market", { asked: true, visitMin: 30 }), stop("b", "food", { visitMin: 45 }), stop("h", "lodging", { lodging: true, role: "finish", visitMin: 30 })],
    { totalMin: 84.4, km: 1.64, repeatedKm: 0.011, endGapM: 12.4, backWayM: 20.2, rules: [{ rule: "loop", status: "met" }] },
    { askedMin: 90, loop: true, count: 3, focusKinds: ["market"], askedStops: ["Carmel Market"], vagueCount: [1, 2], directTo: false, destination: true },
  );
const names = ["Carmel Market", "Cafe Xoho", "Hotel Secret"];

describe("summary v1 (the product format)", () => {
  it("is byte-identical to the pre-v2 output", () => {
    const f = features();
    expect(JSON.stringify(summarize("X", f, names, ["time_undershoot"]))).toBe(
      '{"label":"X","stops":[{"kind":"market","name":"Carmel Market","asked":true,"pinned":false},{"kind":"food","name":"Cafe Xoho","asked":false,"pinned":false},{"kind":"lodging","name":"<destination>","asked":false,"pinned":false}],"totalMin":84,"km":1.6,"endGapM":12,"repeatedKm":0.01,"backWayM":20,"verdict":[{"rule":"loop","status":"met"}],"flags":["time_undershoot"]}',
    );
    expect(JSON.stringify(requestSummary(f))).toBe('{"askedMin":90,"loop":true,"count":3,"focusKinds":["market"]}');
  });
});

describe("summary v2 (the benchmark format)", () => {
  it("adds visit minutes, role, fit, counts and the request facts", () => {
    const f = features();
    const s = summarize("X", f, names, [], { version: 2 });
    expect(s.stops.map((x) => [x.visitMin, x.role])).toEqual([[30, "visit"], [45, "visit"], [30, "finish"]]);
    expect([s.timeFitPct, s.stopCount, s.meals]).toEqual([94, 3, 1]);
    expect(requestSummary(f, { version: 2 })).toMatchObject({ askedStops: ["Carmel Market"], vagueCount: [1, 2], destination: true, directTo: false });
  });
  it("hides the flags when withFlags is false", () => {
    expect(summarize("X", features(), names, ["time_undershoot"], { version: 2, withFlags: false }).flags).toEqual([]);
    expect(summarize("X", features(), names, ["time_undershoot"], { version: 2 }).flags).toEqual(["time_undershoot"]);
  });
  it("has no coordinates, ids or lodging name", () => {
    const f = features();
    const text = JSON.stringify([summarize("X", f, names, [], { version: 2 }), requestSummary(f, { version: 2 }), summaryLine(summarize("X", f, names, [], { version: 2 }), requestSummary(f, { version: 2 }))]);
    expect(text).not.toContain("Hotel Secret");
    expect(text).toContain("<destination>");
    expect(text).not.toMatch(/lat|lng|coordinates|"id"|why/);
  });
});

describe("summaryLine (Jev format J1)", () => {
  it("reads as one plain line", () => {
    const f = features();
    expect(summaryLine(summarize("X", f, names, [], { version: 2 }), requestSummary(f, { version: 2 }))).toBe(
      "Walk X: 3 stops: Carmel Market (market, 30 min), Cafe Xoho (food, 45 min), destination (lodging, 30 min, finish); 84 of 90 min (94%); 1.6 km; loop closed; 0.0 km of street repeated; 20 m back ways; flags: none",
    );
  });
  it("reduces hostile place names to plain, capped text with no markup, quotes or newlines", () => {
    for (const payload of Object.values(INJECTION_PAYLOADS)) {
      const f = feat([stop("a", "park")]);
      const line = summaryLine(summarize("X", f, [payload], [], { version: 2 }));
      expect(line).not.toMatch(/[<>"{}[\]|\\\n\r]/);
      expect(line).not.toMatch(/[‪-‮⁦-⁩\u{e0000}-\u{e007f}]/u);
      expect(line.length).toBeLessThan(300);
      if (payload.includes("</data>")) expect(line).not.toContain("</data>");
    }
    expect(MARKER).toBe("ZQX7");
  });
});
