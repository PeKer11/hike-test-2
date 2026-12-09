import { describe, expect, it } from "vitest";

import { dropPickIfRemoved, togglePick } from "@/lib/route/stop-pick";

describe("stop pick", () => {
  it("picks a stop, one at a time", () => {
    expect(togglePick(null, "a")).toBe("a");
    expect(togglePick("a", "b")).toBe("b");
  });
  it("tapping the picked stop again unpicks it", () => {
    expect(togglePick("a", "a")).toBeNull();
  });
  it("removing the picked stop clears the pick; removing another keeps it", () => {
    expect(dropPickIfRemoved("a", "a")).toBeNull();
    expect(dropPickIfRemoved("a", "b")).toBe("a");
    expect(dropPickIfRemoved(null, "b")).toBeNull();
  });
});
