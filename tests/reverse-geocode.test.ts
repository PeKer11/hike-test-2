import { describe, expect, it } from "vitest";

import { cityFromReverse, reverseCacheKey, roundCoord } from "@/lib/reverse-geocode";

describe("roundCoord", () => {
  it("rounds to 2 decimals (about 1 km)", () => {
    expect(roundCoord(32.08049)).toBe(32.08);
    expect(roundCoord(34.7818)).toBe(34.78);
    expect(roundCoord(-34.786)).toBe(-34.79);
  });
});

describe("reverseCacheKey", () => {
  it("is the same for nearby points and differs by language", () => {
    expect(reverseCacheKey(32.0801, 34.7801, "he")).toBe(reverseCacheKey(32.0849, 34.7849, "he"));
    expect(reverseCacheKey(32.08, 34.78, "he")).not.toBe(reverseCacheKey(32.08, 34.78, "en"));
  });
});

describe("cityFromReverse", () => {
  it("prefers city, then town, village, municipality", () => {
    expect(cityFromReverse({ address: { city: "Tel Aviv-Yafo", town: "x" } })).toBe("Tel Aviv-Yafo");
    expect(cityFromReverse({ address: { town: "Zichron", village: "y" } })).toBe("Zichron");
    expect(cityFromReverse({ address: { village: "Ein Hod", municipality: "z" } })).toBe("Ein Hod");
    expect(cityFromReverse({ address: { municipality: "Merhavim" } })).toBe("Merhavim");
  });
  it("returns null for anything else", () => {
    expect(cityFromReverse({ address: { road: "Allenby" } })).toBeNull();
    expect(cityFromReverse({ address: { city: "  " } })).toBeNull();
    expect(cityFromReverse({ error: "Unable to geocode" })).toBeNull();
    expect(cityFromReverse(null)).toBeNull();
    expect(cityFromReverse("text")).toBeNull();
    expect(cityFromReverse({ address: { city: 5 } })).toBeNull();
  });
  it("trims and caps the length", () => {
    expect(cityFromReverse({ address: { city: " Haifa " } })).toBe("Haifa");
    expect(cityFromReverse({ address: { city: "a".repeat(200) } })!.length).toBeLessThanOrEqual(60);
  });
});
