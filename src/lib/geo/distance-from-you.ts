import type { Units } from "@/lib/utils/units";

const METERS_PER_MILE = 1609.344;

/**
 * The map popup line "how far is this from me" (straight line). Under a kilometre: metres rounded to 10; from a
 * kilometre up: one decimal. In miles: one decimal at any distance. Null when the number is not a distance.
 */
export function distanceFromYouLine(meters: number, units: Units, lang: "he" | "en"): string | null {
  if (!Number.isFinite(meters) || meters < 0) return null;
  const he = lang === "he";
  if (units === "miles") {
    const mi = (meters / METERS_PER_MILE).toFixed(1);
    return he ? `${mi} מייל ממך` : `${mi} mi from you`;
  }
  const tens = Math.round(meters / 10) * 10;
  if (tens < 1000) return he ? `${tens} מ׳ ממך` : `${tens} m from you`;
  const km = (meters / 1000).toFixed(1);
  return he ? `${km} ק״מ ממך` : `${km} km from you`;
}
