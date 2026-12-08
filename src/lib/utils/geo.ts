import type { Coordinates, OrsCoordinate } from "@/lib/types";
import type { Units } from "@/lib/utils/units";

const EARTH_RADIUS_METERS = 6371000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function haversineDistance(a: Coordinates, b: Coordinates): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = toRadians(b.lat - a.lat);
  const deltaLng = toRadians(b.lng - a.lng);

  const hav =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(hav));
}

/**
 * Compass bearing from a to b, in degrees clockwise from north.
 *
 * `walk-tracker.ts` and `poi-alerter.ts` each carry their own private copy of
 * this; they are deliberately left alone rather than pointed here, since
 * rewriting two working files is not part of any change that needed a third
 * caller. New callers use this one.
 */
export function bearingBetween(a: Coordinates, b: Coordinates): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLng = toRadians(b.lng - a.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * The smaller of the two angles between two bearings, 0–180 degrees. Wraps, so
 * 350° and 10° are 20° apart rather than 340°.
 */
export function angleDifference(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export function toOrsCoord(coord: Coordinates): OrsCoordinate {
  return [coord.lng, coord.lat];
}

export function fromOrsCoord(coord: OrsCoordinate): Coordinates {
  return { lat: coord[1], lng: coord[0] };
}

export function closestPointOnSegment(
  p: Coordinates,
  a: Coordinates,
  b: Coordinates,
): Coordinates {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return a;
  const t = Math.max(0, Math.min(1, ((p.lng - a.lng) * dx + (p.lat - a.lat) * dy) / lenSq));
  return { lat: a.lat + t * dy, lng: a.lng + t * dx };
}

function positionAlongRoute(point: Coordinates, geometry: Coordinates[]): number {
  let minDist = Infinity;
  let bestPos = 0;
  let cumDist = 0;

  for (let i = 0; i < geometry.length - 1; i++) {
    const proj = closestPointOnSegment(point, geometry[i], geometry[i + 1]);
    const dist = haversineDistance(point, proj);
    if (dist < minDist) {
      minDist = dist;
      bestPos = cumDist + haversineDistance(geometry[i], proj);
    }
    cumDist += haversineDistance(geometry[i], geometry[i + 1]);
  }

  return bestPos;
}

// Walking distance from `from` to `to` along the route geometry.
// Returns 0 if `to` is behind `from` (already passed).
export function routeDistanceBetween(
  geometry: Coordinates[],
  from: Coordinates,
  to: Coordinates,
): number {
  if (geometry.length < 2) return haversineDistance(from, to);
  const fromPos = positionAlongRoute(from, geometry);
  const toPos = positionAlongRoute(to, geometry);
  return Math.max(0, toPos - fromPos);
}

const FEET_PER_METER = 3.28084;
const METERS_PER_MILE = 1609.344;

/** Feet for a short way: nearest 10 under 100, nearest 50 above, never "0 ft". */
function feetText(meters: number): string {
  const ft = meters * FEET_PER_METER;
  return String(ft < 100 ? Math.max(10, Math.round(ft / 10) * 10) : Math.round(ft / 50) * 50);
}

export function formatDistance(meters: number, lang: "en" | "he" = "en", units: Units = "km"): string {
  const he = lang === "he";
  if (!Number.isFinite(meters)) {
    return he ? "מרחק לא ידוע" : "Unknown distance";
  }

  if (units === "miles") {
    // Under 0.1 mi (528 ft) is feet; the rounding to 50 never reaches 550, so 0.1 mi starts at 530 ft.
    if (meters * FEET_PER_METER < 530) return `${feetText(meters)} ${he ? "רגל" : "ft"}`;
    return `${(meters / METERS_PER_MILE).toFixed(1)} ${he ? "מייל" : "mi"}`;
  }

  if (meters < 1000) {
    return `${Math.round(meters)} ${he ? "מ׳" : "m"}`;
  }

  return `${(meters / 1000).toFixed(1)} ${he ? "ק״מ" : "km"}`;
}

/** A short way as a walker hears it ("120 m", "400 ft"): metres stay metres however far, feet switch to miles. */
export function formatShortDistance(meters: number, lang: "en" | "he" = "en", units: Units = "km"): string {
  if (units === "miles") return formatDistance(meters, lang, units);
  return `${Math.round(meters)} ${lang === "he" ? "מ׳" : "m"}`;
}

/** The unit word alone for a distance or a speed label. */
export function distanceUnitLabel(lang: "en" | "he", units: Units = "km"): string {
  if (units === "miles") return lang === "he" ? "מייל" : "mi";
  return lang === "he" ? "ק״מ" : "km";
}

/** A walk length given in km ("2.4 km" or "1.5 mi"): one decimal, never feet. */
export function formatKm(km: number, lang: "en" | "he" = "en", units: Units = "km"): string {
  return `${convertKm(km, units).toFixed(1)} ${distanceUnitLabel(lang, units)}`;
}

/** Pace per distance: min/km or min/mi. */
export function paceUnitLabel(lang: "en" | "he", units: Units = "km"): string {
  if (units === "miles") return lang === "he" ? "דק׳/מייל" : "min/mi";
  return lang === "he" ? "דק׳/ק״מ" : "min/km";
}

/** A pace in minutes per km, shown per the chosen unit. */
export function convertPace(minPerKm: number, units: Units = "km"): number {
  return units === "miles" ? minPerKm * (METERS_PER_MILE / 1000) : minPerKm;
}

/** Kilometres as a number in the chosen unit. */
export function convertKm(km: number, units: Units = "km"): number {
  return units === "miles" ? km / (METERS_PER_MILE / 1000) : km;
}

/** Speed in km/h shown per the chosen unit (km/h or mph). */
export function speedUnitLabel(lang: "en" | "he", units: Units = "km"): string {
  if (units === "miles") return lang === "he" ? "מייל/ש׳" : "mph";
  return lang === "he" ? "קמ״ש" : "km/h";
}

/** North/south/east/west box around a path (Google's LatLngBoundsLiteral), or null when it has fewer than 2 points. */
export function boundsOf(path: Coordinates[]): { north: number; south: number; east: number; west: number } | null {
  if (path.length < 2) return null;
  const lats = path.map((c) => c.lat);
  const lngs = path.map((c) => c.lng);
  return { north: Math.max(...lats), south: Math.min(...lats), east: Math.max(...lngs), west: Math.min(...lngs) };
}
