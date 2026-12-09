/** Pure helpers for the "city name on the location chip" lookup (kept free of server-only code so tests and the client can share them). */

/** About 1 km: all that is ever sent to the lookup. */
export function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

export function reverseCacheKey(lat: number, lng: number, lang: "he" | "en"): string {
  return `traike.city.v1:${lang}:${roundCoord(lat).toFixed(2)},${roundCoord(lng).toFixed(2)}`;
}

/** The place name out of a Nominatim reverse answer: city, else town, village, municipality; anything else is null. */
export function cityFromReverse(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const address = (data as { address?: unknown }).address;
  if (!address || typeof address !== "object") return null;
  const a = address as Record<string, unknown>;
  for (const key of ["city", "town", "village", "municipality"]) {
    const v = a[key];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 60);
  }
  return null;
}
