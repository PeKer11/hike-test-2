import { createHash } from "node:crypto";

import type { RouteFeatures } from "@/lib/aligner/features";
import { osmInterest } from "@/lib/route-choice/ranker-features";
import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { corridorQuery, measureBackWays, parseBackWays, thinRoute, type BackWay } from "@/lib/walk/back-ways";
import { legKmsFromGeometry } from "@/lib/walk/timing";

/** corridorQuery's own cap: the walks share it. */
const QUERY_POINTS = 60;
/** More than this much of a walk outside the fetched corridor: nobody looked, so it is unknown. */
const MAX_UNSEEN_M = 20;
const CACHE_MAX = 20;
const TIMEOUT_MS = 6000;

export interface StreetWalk {
  features: RouteFeatures;
  geometry?: Coordinates[];
  /** Start, every stop in order, and the finish of a loop. */
  waypoints: Coordinates[];
}

/** A tagged OSM place this close to a stop is that stop. */
const INTEREST_MATCH_M = 30;
/** An answer this long may have been cut: interest is then unknown. */
const MAX_INTEREST = 500;

/** A notable OSM place: where it is and its osmInterest. Nothing else is kept (no tags, names or ids). */
export interface InterestPoint {
  at: Coordinates;
  interest: number;
}
export interface StreetData {
  ways: BackWay[];
  /** Undefined when not looked up (unknown). */
  interest?: InterestPoint[];
}
/** A plain list of back-ways means interest was not looked up. */
export type FetchStreets = (line: Coordinates[], stops: Coordinates[]) => Promise<BackWay[] | StreetData>;

const pts = (ps: Coordinates[]) => ps.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(",");

/** The back-way corridor query plus, in the same request, the notable places at the stops (§16.2 osmInterest). */
export function streetQuery(line: Coordinates[], stops: Coordinates[]): string {
  if (!stops.length) return corridorQuery(line);
  const around = `(around:${INTEREST_MATCH_M},${pts(stops)})`;
  return (
    corridorQuery(line) +
    `(${["wikidata", "wikipedia", "heritage", "historic"].map((t) => `nwr["${t}"]${around};`).join("")}` +
    `nwr["tourism"~"^(attraction|artwork|viewpoint)$"]${around};);out tags center ${MAX_INTEREST};`
  );
}

type StreetElement = Parameters<typeof parseBackWays>[0][number] & { lat?: number; lon?: number; center?: { lat: number; lon: number } };

export function parseStreets(elements: StreetElement[]): StreetData {
  const placed = elements.filter((e) => e.center || (e.type === "node" && typeof e.lat === "number"));
  const interest = placed.length >= MAX_INTEREST
    ? undefined
    : placed.flatMap((e) => {
        const v = osmInterest(e.tags);
        const c = e.center ?? { lat: e.lat!, lon: e.lon! };
        return v > 0 ? [{ at: { lat: c.lat, lng: c.lon }, interest: v }] : [];
      });
  return { ways: parseBackWays(elements), ...(interest ? { interest } : {}) };
}

/** Each stop's interest from the places looked up around it: the best match, or 0 when none. */
function fillInterest(walk: StreetWalk, points: InterestPoint[]): void {
  walk.features.stops.forEach((s, i) => {
    const p = walk.waypoints[i + 1];
    if (!p) return;
    s.interest = Math.max(0, ...points.filter((x) => haversineDistance(x.at, p) <= INTEREST_MATCH_M).map((x) => x.interest));
  });
}

const cache = new Map<string, StreetData>();

/** The route cut at its waypoints: piece i is the leg that arrives at waypoint i + 1. */
function legLines(geometry: Coordinates[], waypoints: Coordinates[]): Coordinates[][] {
  const kms = legKmsFromGeometry(geometry, waypoints);
  const out: Coordinates[][] = [];
  let from = 0;
  let at = 0;
  let target = 0;
  let i = 0;
  for (const km of kms) {
    target += km;
    while (i < geometry.length - 1 && at / 1000 < target - 1e-9) {
      at += haversineDistance(geometry[i], geometry[i + 1]);
      i += 1;
    }
    out.push(geometry.slice(from, i + 1));
    from = i;
  }
  return out;
}

/** Extra minutes each stop adds: the legs into and out of it, less the straight line past it. A stop the walk ends at has none. */
export function detourMinutes(ids: string[], geometry: Coordinates[], waypoints: Coordinates[], paceMinPerKm: number): Record<string, number> {
  const kms = legKmsFromGeometry(geometry, waypoints);
  const out: Record<string, number> = {};
  ids.forEach((id, i) => {
    if (kms[i] === undefined || kms[i + 1] === undefined) return;
    const direct = haversineDistance(waypoints[i], waypoints[i + 2]) / 1000;
    out[id] = Math.round(Math.max(0, kms[i] + kms[i + 1] - direct) * paceMinPerKm);
  });
  return out;
}

/**
 * Fills the back-way numbers of every walk from ONE lookup around all of them. A failed lookup, or a walk that strays
 * outside what was looked at, stays unknown (never 0). Never throws.
 */
export async function measureStreets(walks: StreetWalk[], fetchWays: FetchStreets): Promise<void> {
  const lines = walks.filter((w) => (w.geometry?.length ?? 0) >= 2);
  for (const w of walks) w.features.alleysUnchecked = true;
  if (!lines.length) return;
  const share = Math.max(2, Math.floor(QUERY_POINTS / lines.length));
  const corridor = lines.flatMap((w) => thinRoute(w.geometry!, share));
  const stops = [...new Map(walks.flatMap((w) => w.waypoints.slice(1, 1 + w.features.stops.length)).map((p) => [pts([p]), p])).values()];
  const key = createHash("sha256").update(JSON.stringify([corridor, stops])).digest("hex");
  let data = cache.get(key);
  if (!data) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const got = await Promise.race([
        fetchWays(corridor, stops),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
        }),
      ]);
      data = Array.isArray(got) ? { ways: got } : got;
    } catch {
      return;
    } finally {
      clearTimeout(timer);
    }
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, data);
  }
  const ways = data.ways;
  if (data.interest) for (const w of walks) fillInterest(w, data.interest);
  const closed = ways.filter((w) => w.private);
  for (const { features, geometry, waypoints } of lines) {
    if (measureBackWays(geometry!, [], corridor).backWayM > MAX_UNSEEN_M) continue;
    const m = measureBackWays(geometry!, ways);
    delete features.alleysUnchecked;
    features.backWayM = Math.round(m.backWayM);
    features.backWayShare = m.routeM > 0 ? m.backWayM / m.routeM : 0;
    features.privateM = Math.round(measureBackWays(geometry!, closed).backWayM);
    legLines(geometry!, waypoints).forEach((leg, i) => {
      if (features.stops[i]) features.stops[i].legBackWayM = Math.round(measureBackWays(leg, ways).backWayM);
    });
  }
}
