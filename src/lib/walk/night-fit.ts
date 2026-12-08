import type { Attraction, AttractionCategory, Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";

/**
 * Whether a place is worth walking to after dark. "day" = a park, nature, viewpoint, beach, trail or a hidden corner:
 * pointless (or unpleasant) in the dark. Everything else (food, markets, shops, entertainment, lit landmarks,
 * promenades) is "night-ok". Pure: no clock, no network.
 */
export type NightFit = "day" | "night-ok";

const DAY_CATEGORIES: ReadonlySet<AttractionCategory> = new Set(["park", "nature", "viewpoint"]);
const DAY_LEISURE = new Set(["park", "garden", "nature_reserve", "beach_resort"]);
const DAY_HIGHWAY = new Set(["path", "track", "steps"]);
const DAY_ROUTE = new Set(["hiking", "foot"]);
const FALSY = new Set(["", "0", "no", "false"]);
const truthy = (v: string | undefined): boolean => v !== undefined && !FALSY.has(v.toLowerCase());

/** The part of a place the night check reads. */
export type NightFitPlace = Pick<Attraction, "category" | "tags"> & { name?: string };

export function placeNightFit(place: NightFitPlace, scenery = false): NightFit {
  const t = place.tags ?? {};
  // A park that is lit, or a promenade, is a fine evening walk.
  if (t.lit === "yes" || t.highway === "pedestrian" || /promenade|טיילת/i.test(place.name ?? t.name ?? "")) return "night-ok";
  if (scenery || DAY_CATEGORIES.has(place.category)) return "day";
  if (t.natural || t.tourism === "viewpoint" || DAY_LEISURE.has(t.leisure ?? "") || DAY_HIGHWAY.has(t.highway ?? "") || DAY_ROUTE.has(t.route ?? "")) return "day";
  if (truthy(t.hidden) || truthy(t.secluded)) return "day";
  return "night-ok";
}

export const isDayOnly = (place: NightFitPlace, scenery = false): boolean => placeNightFit(place, scenery) === "day";

/** Known to be closed right now: only when the data says so (a place with no opening info is never excluded). */
export function isClosedNow(place: Pick<Attraction, "tags">): boolean {
  const t = place.tags ?? {};
  const open = (t.open_now ?? t.openNow ?? "").toLowerCase();
  return open === "no" || open === "false" || open === "0" || truthy(t.closed_now);
}

export interface DarkStop {
  id: string;
  pinned?: boolean;
  dayOnly?: boolean;
  /** Minutes from now until the walker reaches it; null/absent = unknown. */
  arriveMin?: number | null;
}

/**
 * The stops to give up because they are for daylight and the walker would reach them after sunset. Never a pinned stop,
 * never every stop: when all the remaining ones would go, the first of them stays. Empty when sunset is unknown.
 */
export function darkDrops(stops: readonly DarkStop[], nowMs: number, sunsetAtMs: number | null): string[] {
  if (sunsetAtMs === null || stops.length < 2) return [];
  const late = stops.filter((s) => !s.pinned && s.dayOnly === true && typeof s.arriveMin === "number" && nowMs + s.arriveMin * 60_000 >= sunsetAtMs);
  if (late.length === 0) return [];
  const drops = late.length === stops.length ? late.slice(1) : late;
  return drops.map((s) => s.id);
}

/**
 * Minutes from now until each remaining stop, in visit order: the metres the app already measures along the route
 * (`metersAhead`) at the walker's pace, plus the visit time of the stops before it. A stop with no measure is
 * estimated from the straight line from the previous point.
 */
export function arrivalMinutes(
  stops: ReadonlyArray<{ id: string; coordinates: Coordinates; avgVisitMinutes: number }>,
  metersAhead: Record<string, number | null | undefined>,
  from: Coordinates,
  paceMinPerKm: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  let visitSoFar = 0;
  let prev = from;
  let prevMin = 0;
  for (const s of stops) {
    const m = metersAhead[s.id];
    const walkMin = typeof m === "number" ? (m / 1000) * paceMinPerKm : prevMin + (haversineDistance(prev, s.coordinates) / 1000) * 1.3 * paceMinPerKm;
    out[s.id] = walkMin + visitSoFar;
    visitSoFar += s.avgVisitMinutes;
    prev = s.coordinates;
    prevMin = walkMin;
  }
  return out;
}
