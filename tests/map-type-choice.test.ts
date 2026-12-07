// The walk opens on satellite; the walker's own saved pick always wins.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadMapType, saveMapType, shownMapType } from "@/lib/map/map-type-choice";

describe("map type choice", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });

  it("with no saved pick: satellite while walking, plain map while planning", () => {
    expect(loadMapType()).toBeNull();
    expect(shownMapType(loadMapType(), true)).toBe("satellite");
    expect(shownMapType(loadMapType(), false)).toBe("map");
  });

  it("keeps an explicit pick in both", () => {
    saveMapType("map");
    expect(shownMapType(loadMapType(), true)).toBe("map");
    saveMapType("satellite");
    expect(shownMapType(loadMapType(), false)).toBe("satellite");
  });
});
