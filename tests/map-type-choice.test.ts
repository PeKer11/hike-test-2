// The map opens on satellite, planning and walking; the walker's own saved pick always wins.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadMapType, saveMapType, shownMapType } from "@/lib/map/map-type-choice";

describe("map type choice", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });

  it("with no saved pick: satellite", () => {
    expect(loadMapType()).toBeNull();
    expect(shownMapType(loadMapType())).toBe("satellite");
  });

  it("keeps an explicit pick", () => {
    saveMapType("map");
    expect(shownMapType(loadMapType())).toBe("map");
    saveMapType("satellite");
    expect(shownMapType(loadMapType())).toBe("satellite");
  });
});
