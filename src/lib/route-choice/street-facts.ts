import { createHash } from "node:crypto";

import type { RouteFeatures } from "@/lib/aligner/features";
import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { measureBackWays, thinRoute, type BackWay } from "@/lib/walk/back-ways";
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

const cache = new Map<string, BackWay[]>();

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
export async function measureStreets(walks: StreetWalk[], fetchWays: (line: Coordinates[]) => Promise<BackWay[]>): Promise<void> {
  const lines = walks.filter((w) => (w.geometry?.length ?? 0) >= 2);
  for (const w of walks) w.features.alleysUnchecked = true;
  if (!lines.length) return;
  const share = Math.max(2, Math.floor(QUERY_POINTS / lines.length));
  const corridor = lines.flatMap((w) => thinRoute(w.geometry!, share));
  const key = createHash("sha256").update(JSON.stringify(corridor)).digest("hex");
  let ways = cache.get(key);
  if (!ways) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      ways = await Promise.race([
        fetchWays(corridor),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
        }),
      ]);
    } catch {
      return;
    } finally {
      clearTimeout(timer);
    }
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, ways);
  }
  const closed = ways.filter((w) => w.private);
  for (const { features, geometry, waypoints } of lines) {
    if (measureBackWays(geometry!, [], corridor).backWayM > MAX_UNSEEN_M) continue;
    const m = measureBackWays(geometry!, ways);
    delete features.alleysUnchecked;
    features.backWayM = Math.round(m.backWayM);
    features.backWayShare = m.routeM > 0 ? m.backWayM / m.routeM : 0;
    features.privateM = Math.round(measureBackWays(geometry!, closed).backWayM);
    legLines(geometry!, waypoints).forEach((leg, i) => {
      if (features.stops[i]) features.stops[i].legBackWayM = Math.round(measureBackWays(leg, ways!).backWayM);
    });
  }
}
