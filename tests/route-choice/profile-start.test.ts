import { describe, expect, it } from "vitest";

import { feat, stop } from "../aligner/helpers";
import { profileStart } from "@/lib/route-choice/profile-start";
import { FEATURE_NAMES } from "@/lib/route-choice/ranker-features";
import { GLOBAL_WEIGHTS, rankerPick } from "@/lib/route-choice/ranker";
import { readTastes } from "@/lib/assistant/defaults";

const at = (name: string) => FEATURE_NAMES.indexOf(name);

describe("profile starting point (§16.2, first row)", () => {
  it("nothing set: no offset", () => {
    expect(profileStart({}).every((v) => v === 0)).toBe(true);
    expect(profileStart({ streetLevel: "balanced", tastes: {}, attractionFocus: [] })).toHaveLength(FEATURE_NAMES.length);
  });
  it("tastes more/less shift that kind's share", () => {
    const o = profileStart({ tastes: { park: "more", food: "less" } });
    expect(o[at("share_park")]).toBe(0.5);
    expect(o[at("share_food")]).toBe(-0.5);
  });
  it("attraction_focus and the street setting map onto taste weights only, never defects or broken rules", () => {
    const o = profileStart({ attractionFocus: ["must_see", "viewpoints", "nature_parks"], streetLevel: "main" });
    expect(o[at("interest")]).toBeGreaterThan(0);
    expect(o[at("share_viewpoint")]).toBeGreaterThan(0);
    expect(o[at("share_park")]).toBeGreaterThan(0);
    expect(o[at("share_nature")]).toBeGreaterThan(0);
    expect(o[at("backWayShare")]).toBeLessThan(0);
    expect(profileStart({ attractionFocus: ["hidden_gems"] })[at("interest")]).toBeLessThan(0);
    FEATURE_NAMES.forEach((n, i) => {
      if (n.startsWith("defect_") || n === "brokenRules") expect(o[i]).toBe(0);
    });
  });
  it("tips the ranker toward the walker's stated taste", () => {
    const parks = { features: feat([stop("a", "park"), stop("b", "park")]) };
    const museums = { features: feat([stop("c", "museum"), stop("d", "museum")]) };
    const w = (o: number[]) => GLOBAL_WEIGHTS.map((g, i) => g + o[i]);
    expect(rankerPick([parks, museums], { weights: w(profileStart({})) }).index).toBe(1);
    expect(rankerPick([parks, museums], { weights: w(profileStart({ tastes: { park: "more", museum: "less" }, attractionFocus: ["nature_parks"] })) }).index).toBe(0);
  });
  it("the client reads tastes from traike.assistantDefaults.v1, cleaned", () => {
    const storage = { getItem: () => JSON.stringify({ tastes: { park: "more", bogus: "more", food: "lots" } }) };
    expect(readTastes(storage)).toEqual({ park: "more" });
    expect(readTastes({ getItem: () => "{" })).toEqual({});
  });
});
