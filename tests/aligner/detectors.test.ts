import { describe, expect, it } from "vitest";

import { detectDefects } from "@/lib/aligner/detectors";

import { feat, stop } from "./helpers";

const codes = (f: Parameters<typeof detectDefects>[0]) => detectDefects(f).map((d) => d.code);

describe("detectDefects", () => {
  it("a clean walk has no defects", () => {
    expect(detectDefects(feat([stop("a", "food"), stop("b", "park")], {}, { askedMin: 60 }))).toEqual([]);
  });
  it("excluded stop, with its index", () => {
    expect(detectDefects(feat([stop("a"), stop("b", "park", { excluded: true })]))).toContainEqual(expect.objectContaining({ code: "excluded_category", stopIndex: 1 }));
  });
  it("disliked place", () => {
    expect(codes(feat([stop("a", "park", { vote: -1 })]))).toContain("disliked_place");
  });
  it("strict focus: an off-kind stop is off_theme; a pinned one is not flagged", () => {
    const f = feat([stop("a", "food"), stop("b", "park"), stop("c", "museum", { pinned: true })], {}, { focusKinds: ["food"], focusStrict: true });
    expect(detectDefects(f).filter((d) => d.code === "off_theme").map((d) => d.stopIndex)).toEqual([1]);
  });
  it("loose focus: under 2 of 3 stops on the chosen kinds is off_preference", () => {
    expect(codes(feat([stop("a", "food"), stop("b", "park"), stop("c", "museum")], {}, { focusKinds: ["food"] }))).toContain("off_preference");
    expect(codes(feat([stop("a", "food"), stop("b", "food"), stop("c", "museum")], {}, { focusKinds: ["food"] }))).not.toContain("off_preference");
  });
  it("time overshoot picks the biggest-detour free stop; pinned stops are never the target", () => {
    const f = feat([stop("a", "park", { detourMin: 12, pinned: true }), stop("b", "park", { detourMin: 5 }), stop("c", "park", { detourMin: 9 })], { totalMin: 69 }, { askedMin: 30 });
    expect(detectDefects(f)).toContainEqual(expect.objectContaining({ code: "time_overshoot", stopIndex: 2 }));
  });
  it("time within the allowance is fine; under 70% is logged as time_undershoot", () => {
    expect(codes(feat([stop("a")], { totalMin: 32 }, { askedMin: 30 }))).toEqual([]);
    expect(codes(feat([stop("a")], { totalMin: 20 }, { askedMin: 30 }))).toEqual(["time_undershoot"]);
  });
  it("loop that repeats a street", () => {
    expect(codes(feat([stop("a")], { repeatedKm: 0.6 }, { loop: true }))).toContain("retrace_on_loop");
    expect(codes(feat([stop("a")], { repeatedKm: 0.6 }, {}))).not.toContain("retrace_on_loop");
  });
  it("back-ways: thresholds are tighter at night; the worst leg is named", () => {
    const stops = [stop("a", "park", { legBackWayM: 10 }), stop("b", "park", { legBackWayM: 60 })];
    expect(codes(feat(stops, { backWayM: 60, backWayShare: 0.02 }))).not.toContain("back_way");
    const night = detectDefects(feat(stops, { backWayM: 60, backWayShare: 0.02 }, { night: true }));
    expect(night).toContainEqual(expect.objectContaining({ code: "back_way", leg: 1 }));
  });
  it("lodging as the last stop", () => {
    expect(detectDefects(feat([stop("a"), stop("h", "other", { lodging: true })]))).toContainEqual(expect.objectContaining({ code: "destination_as_visit", stopIndex: 1 }));
  });
  it("count mismatch and unasked stop", () => {
    expect(codes(feat([stop("a"), stop("b"), stop("c")], {}, { count: 1 }))).toContain("count_mismatch");
    const f = feat([stop("x"), stop("dest", "park", { asked: true })], {}, { directTo: true });
    expect(detectDefects(f)).toContainEqual(expect.objectContaining({ code: "unasked_stop", stopIndex: 0 }));
  });
  it("two food stops in a row", () => {
    expect(detectDefects(feat([stop("a", "food"), stop("b", "food")]))).toContainEqual(expect.objectContaining({ code: "meal_doubling", stopIndex: 1 }));
  });
});
