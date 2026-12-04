import { describe, expect, it } from "vitest";

import { isNight, sunTimes } from "@/lib/walk/sun";

const TEL_AVIV = { lat: 32.0853, lng: 34.7818 };
const PATTAYA = { lat: 12.9236, lng: 100.8825 };

/** Clock minutes of an instant in a zone `offsetH` hours from UTC. The expected times are hand-checked against the NOAA formulas. */
function localMin(ms: number, offsetH: number): number {
  const d = new Date(ms + offsetH * 3_600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
const hm = (h: number, m: number) => h * 60 + m;

describe("sunTimes", () => {
  it("Tel Aviv on the June solstice (UTC+3)", () => {
    const t = sunTimes(Date.UTC(2026, 5, 21, 9), TEL_AVIV.lat, TEL_AVIV.lng)!;
    expect(Math.abs(localMin(t.sunrise, 3) - hm(5, 35))).toBeLessThanOrEqual(3);
    expect(Math.abs(localMin(t.sunset, 3) - hm(19, 50))).toBeLessThanOrEqual(3);
  });

  it("Tel Aviv on the December solstice (UTC+2)", () => {
    const t = sunTimes(Date.UTC(2026, 11, 21, 9), TEL_AVIV.lat, TEL_AVIV.lng)!;
    expect(Math.abs(localMin(t.sunrise, 2) - hm(6, 37))).toBeLessThanOrEqual(3);
    expect(Math.abs(localMin(t.sunset, 2) - hm(16, 40))).toBeLessThanOrEqual(3);
  });

  it("Pattaya in December and June (UTC+7)", () => {
    const dec = sunTimes(Date.UTC(2026, 11, 21, 6), PATTAYA.lat, PATTAYA.lng)!;
    expect(Math.abs(localMin(dec.sunrise, 7) - hm(6, 33))).toBeLessThanOrEqual(3);
    expect(Math.abs(localMin(dec.sunset, 7) - hm(17, 55))).toBeLessThanOrEqual(3);
    const jun = sunTimes(Date.UTC(2026, 5, 21, 6), PATTAYA.lat, PATTAYA.lng)!;
    expect(Math.abs(localMin(jun.sunrise, 7) - hm(5, 51))).toBeLessThanOrEqual(3);
    expect(Math.abs(localMin(jun.sunset, 7) - hm(18, 44))).toBeLessThanOrEqual(3);
  });

  it("has no sunrise in polar night or polar day", () => {
    expect(sunTimes(Date.UTC(2026, 11, 21, 12), 78, 15)).toBeNull();
    expect(sunTimes(Date.UTC(2026, 5, 21, 12), 78, 15)).toBeNull();
  });
});

describe("isNight", () => {
  it("is day at noon and night at midnight in Tel Aviv", () => {
    expect(isNight(Date.UTC(2026, 11, 21, 10), TEL_AVIV.lat, TEL_AVIV.lng)).toBe(false);
    expect(isNight(Date.UTC(2026, 11, 21, 22), TEL_AVIV.lat, TEL_AVIV.lng)).toBe(true);
  });

  it("starts 30 minutes after sunset, not at sunset", () => {
    const { sunset, sunrise } = sunTimes(Date.UTC(2026, 11, 21, 9), TEL_AVIV.lat, TEL_AVIV.lng)!;
    expect(isNight(sunset + 10 * 60_000, TEL_AVIV.lat, TEL_AVIV.lng)).toBe(false);
    expect(isNight(sunset + 40 * 60_000, TEL_AVIV.lat, TEL_AVIV.lng)).toBe(true);
    // ...and ends at sunrise.
    expect(isNight(sunrise - 10 * 60_000, TEL_AVIV.lat, TEL_AVIV.lng)).toBe(true);
    expect(isNight(sunrise + 10 * 60_000, TEL_AVIV.lat, TEL_AVIV.lng)).toBe(false);
  });

  it("works in Pattaya, an hour either side of the evening twilight", () => {
    const { sunset } = sunTimes(Date.UTC(2026, 5, 21, 6), PATTAYA.lat, PATTAYA.lng)!;
    expect(isNight(sunset + 20 * 60_000, PATTAYA.lat, PATTAYA.lng)).toBe(false);
    expect(isNight(sunset + 45 * 60_000, PATTAYA.lat, PATTAYA.lng)).toBe(true);
  });

  it("polar night is always night, polar day never", () => {
    expect(isNight(Date.UTC(2026, 11, 21, 12), 78, 15)).toBe(true);
    expect(isNight(Date.UTC(2026, 5, 21, 0), 78, 15)).toBe(false);
  });
});
