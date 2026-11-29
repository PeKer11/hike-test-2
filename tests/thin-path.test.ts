import { describe, expect, it } from "vitest";

import { distanceToPath, thinPath } from "@/lib/places/path";

const M = 1 / 111_320;
const at = (northM: number, eastM = 0) => ({ lat: 32 + northM * M, lng: 34 + (eastM * M) / Math.cos((32 * Math.PI) / 180) });

describe("thinPath", () => {
  // 300 fixes taken standing still, then a short walk with two corners: even decimation spends its points on the standstill.
  const track = [
    ...Array.from({ length: 300 }, (_, i) => at((i % 3) * 0.5)),
    ...Array.from({ length: 21 }, (_, i) => at(i * 10)),
    ...Array.from({ length: 9 }, (_, i) => at(200, i * 10)),
    ...Array.from({ length: 21 }, (_, i) => at(200 - i * 10, 80)),
  ];

  it("keeps the corners and both ends within its point cap", () => {
    const thin = thinPath(track, 12);
    expect(thin.length).toBeLessThanOrEqual(12);
    expect(thin[0]).toEqual(track[0]);
    expect(thin[thin.length - 1]).toEqual(track[track.length - 1]);
    for (const p of track) expect(distanceToPath(p, thin)).toBeLessThan(8);
  });

  it("leaves a short line alone", () => {
    const line = [at(0), at(50), at(50, 50)];
    expect(thinPath(line, 150)).toBe(line);
  });
});
