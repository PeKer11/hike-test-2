// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatKm } from "@/lib/utils/geo";
import { setUnits } from "@/lib/utils/units";
import { violationText } from "@/lib/walk/chat/proposal";
import { shortcutCopy } from "@/lib/walk/shortcut";
import { spd, walkCopy } from "@/lib/walk/walk-copy";

// Node's own experimental localStorage can shadow jsdom's, so use a plain store.
beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("units in walk copy", () => {
  it("formatKm keeps km text and converts for miles", () => {
    expect(formatKm(2.44, "en")).toBe("2.4 km");
    expect(formatKm(2.44, "he")).toBe("2.4 ק״מ");
    expect(formatKm(1.609344, "en", "miles")).toBe("1.0 mi");
  });

  it("speeds and short distances follow the chosen unit", () => {
    expect(spd(4.5, "en")).toBe("4.5 km/h");
    expect(shortcutCopy.en.body(3, 200)).toBe("Saves about 3 min (200 m).");
    setUnits("miles");
    expect(spd(4.5, "en")).toBe("2.8 mph");
    expect(shortcutCopy.en.body(3, 100)).toBe("Saves about 3 min (350 ft).");
    expect(walkCopy.paceMismatch.en.title(8)).toBe("You're walking about 5 mph");
  });

  it("retrace violation shows the unit", () => {
    const v = [{ kind: "retrace", repeatedKm: 1.6, unchecked: false }] as never;
    expect(violationText(v, "en")).toContain("1.6 km on the same street");
    setUnits("miles");
    expect(violationText(v, "en")).toContain("1.0 mi on the same street");
  });
});
