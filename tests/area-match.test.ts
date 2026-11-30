/** Is a Google place in the walker's town? Names as seen live on 2026-11-30 (Google) against OpenStreetMap's. */
import { describe, expect, it } from "vitest";

import { inArea, type PlaceArea, type TownArea } from "@/lib/places/area-match";

const at = { lat: 32.05, lng: 34.755 };
const town = (names: string[], over: Partial<TownArea> = {}): TownArea => ({ names, parents: [], neighbourhood: false, centre: at, ...over });
const place = (locality: string): PlaceArea => ({ locality: [locality], sub: [] });
const TLV = town(["תל־אביב–יפו", "Tel-Aviv", "תל אביב"]);

describe("inArea", () => {
  it("matches the city however Google writes it, and not the city next door", () => {
    for (const name of ["תל אביב-יפו", "Tel Aviv-Yafo", "תל אביב"]) expect(inArea(place(name), TLV, at), name).toBe(true);
    expect(inArea(place("רמת גן"), TLV, at)).toBe(false);
  });

  it("matches a merged village with and without its dash", () => {
    const binyamina = town(["בנימינה - גבעת עדה", "Binyamina - Givat Ada"]);
    expect(inArea(place("בנימינה גבעת עדה"), binyamina, at)).toBe(true);
    expect(inArea(place("בנימינה גבעת עדה"), town(["גבעת עדה"]), at)).toBe(true);
  });

  it("never matches a name that only contains another", () => {
    const modiin = town(["מודיעין-מכבים-רעות", "מודיעין"]);
    expect(inArea(place("מודיעין מכבים רעות"), modiin, at)).toBe(true);
    expect(inArea(place("מודיעין עילית"), modiin, at)).toBe(false);
    expect(inArea(place("מעגן"), town(["מעגן מיכאל"]), at)).toBe(false);
  });

  it("reads קריית and קרית as one", () => {
    expect(inArea(place("קריית גת"), town(["קרית גת"]), at)).toBe(true);
  });

  it("a neighbourhood is its city and near its centre, never the whole city", () => {
    const jaffa = town(["יפו", "Jaffa"], { neighbourhood: true, parents: ["תל־אביב–יפו"] });
    const city = place("תל אביב-יפו");
    expect(inArea(city, jaffa, { lat: at.lat + 0.005, lng: at.lng })).toBe(true);
    expect(inArea(city, jaffa, { lat: at.lat + 0.03, lng: at.lng })).toBe(false);
    expect(inArea(place("בת ים"), jaffa, at)).toBe(false);
    expect(inArea({ locality: [], sub: ["יפו"] }, jaffa, { lat: 0, lng: 0 })).toBe(true);
  });

  it("says unknown when Google named no town", () => {
    expect(inArea({ locality: [], sub: [], country: "ישראל" }, TLV, at)).toBe("unknown");
  });
});
