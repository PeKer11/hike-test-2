import { describe, expect, it } from "vitest";
import type { Coordinates } from "@/lib/types";
import { buildLoopRoute, type AvoidPolygons } from "@/lib/walk/clean-route";
import { proposalLines, violationButtons, type ProposalPreview } from "@/lib/walk/chat/proposal";
import { FALAFEL, NORTH, START, ladder } from "./helpers/ladder";

describe("a loop when the first try for another way home fails", () => {
  it("a start down a dead-end street: only that street repeats, the rest of the walk is a loop", async () => {
    // The ladder, plus a ~190 m street into its west end that is the only way to the start.
    const spurStart: Coordinates = { lat: NORTH, lng: 34.944 };
    const grid = ladder({ touch: true });
    const spur = Array.from({ length: 9 }, (_, i) => ({ lat: NORTH, lng: 34.944 + (i * 0.002) / 8 }));
    const inRing = (p: Coordinates, ring: number[][]) =>
      ring.reduce((inside, [xi, yi], i) => {
        const [xj, yj] = ring[(i + ring.length - 1) % ring.length];
        return yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi ? !inside : inside;
      }, false);
    const route = async (w: Coordinates[], avoid: AvoidPolygons | null) => {
      const atSpur = (p: Coordinates) => p.lng < 34.946 - 1e-9;
      if ((atSpur(w[0]) || atSpur(w[w.length - 1])) && spur.slice(1, -1).some((p) => avoid?.coordinates.some(([ring]) => inRing(p, ring)))) {
        const { OrsNoRouteError } = await import("@/lib/walk/ors-errors");
        throw new OrsNoRouteError("no route");
      }
      const body = await grid(w.map((p) => (atSpur(p) ? START : p)), avoid);
      return [...(atSpur(w[0]) ? spur.slice(0, -1) : []), ...body, ...(atSpur(w[w.length - 1]) ? [...spur].reverse().slice(1) : [])];
    };
    const r = await buildLoopRoute({ origin: spurStart, stops: [FALAFEL], returnTo: spurStart, route });
    expect(r.quality.repeatedKm).toBeLessThanOrEqual(0.2);
    expect(r.quality.closesLoop).toBe(true);
    expect(r.unchecked).toBeUndefined();
  });

  it("a busy router is not 'no other way': the result says it was not checked", async () => {
    const real = ladder();
    let n = 0;
    const flaky = async (w: Coordinates[], avoid: AvoidPolygons | null) => {
      n += 1;
      if (n > 1 && avoid) throw new Error("ORS 429");
      return real(w, avoid);
    };
    const r = await buildLoopRoute({ origin: START, stops: [FALAFEL], returnTo: START, route: flaky });
    expect(r.quality.repeatedKm).toBeGreaterThan(0.15);
    expect(r.unchecked).toBe(true);
  });

  it("returns the two lines the loop is made of", async () => {
    const r = await buildLoopRoute({ origin: START, stops: [FALAFEL], returnTo: START, route: ladder() });
    expect([...r.parts.out, ...r.parts.home.slice(1)]).toEqual(r.geometry);
  });
});

describe("the card of a loop that walks a street twice", () => {
  const p = { adds: [], dropNames: [], headBack: false, route: { names: ["X"], loop: true } };
  const base = { status: "violates" as const, planMin: 89, totalDistM: 3600, endClock: "01:36" };

  it("is called there and back, with its numbers", () => {
    const preview: ProposalPreview = { ...base, violations: [{ kind: "retrace", repeatedKm: 1.6 }] };
    const lines = proposalLines(p, preview, "he");
    expect(lines.line1).toBe("הלוך-חזור: X");
    expect(lines.line2).toContain("89");
    expect(lines.line2).toContain("3.6");
    expect(lines.line2).toContain("01:36");
    expect(violationButtons(preview, "he").retry).toBeNull();
  });

  it("says it could not check, and offers to try again", () => {
    const preview = { ...base, violations: [{ kind: "retrace" as const, repeatedKm: 1.6, unchecked: true }] };
    expect(proposalLines(p, preview, "he").line2).toContain("לא הצלחתי לבדוק");
    expect(proposalLines(p, preview, "he").line1).toContain("מסלול מעגלי");
    expect(violationButtons(preview, "he").retry).toBe("נסו שוב");
  });
});
