import { describe, expect, it } from "vitest";

import { GoodFixStreak } from "@/lib/walk/good-fix-streak";
import { rejoinBlock } from "@/lib/walk/rejoin";

describe("GoodFixStreak", () => {
  it("settles after three engine-grade fixes in a row and a poor fix starts it again", () => {
    const s = new GoodFixStreak();
    s.record(10);
    s.record(30);
    expect(s.settled).toBe(false);
    s.record(49);
    expect(s.settled).toBe(true);
    s.record(90);
    expect(s.settled).toBe(false);
    s.record(10);
    s.record(10);
    expect(s.settled).toBe(false);
    s.reset();
    s.record(10);
    expect(s.settled).toBe(false);
  });
});

describe("rejoinBlock before the fixes settle", () => {
  const base = { manual: false, inFlight: false, collapsed: false, fixStale: false, sinceLastRejoinMs: Infinity };
  it("holds an automatic redraw back", () => {
    expect(rejoinBlock({ ...base, unsettled: true })).toBe("cooldown");
    expect(rejoinBlock({ ...base, unsettled: false })).toBeNull();
  });
  it("never blocks a redraw the walker taps himself", () => {
    expect(rejoinBlock({ ...base, manual: true, unsettled: true })).toBeNull();
  });
});
