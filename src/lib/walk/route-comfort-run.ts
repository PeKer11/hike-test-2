import type { OrsDirectionsRequest, OrsDirectionsResponse } from "@/lib/types/ors";
import type { Coordinates } from "@/lib/types";
import { toOrsCoord } from "@/lib/utils/geo";
import { decodePolyline } from "@/lib/utils/polyline";
import { corridorLine, measureBackWays, worthComparing, type BackWay, type BackWayMeasure } from "./back-ways";
import { comfortAvoidPolygons, MIN_GAIN_M, type StreetLevel } from "./route-comfort";

/** Each of the two lookups (the ways, then the one compare) gets this long; past it the original simply stays. */
export const COMFORT_STEP_TIMEOUT_MS = 6000;

export interface ComfortRequest {
  /** Start, every stop in order, and the finish: what the original route was built through. */
  waypoints: Coordinates[];
  /** The original route line. */
  geometry: Coordinates[];
  level: StreetLevel;
  night: boolean;
}

export interface ComfortDeps {
  fetchWays: (route: Coordinates[]) => Promise<BackWay[]>;
  directions: (req: OrsDirectionsRequest) => Promise<OrsDirectionsResponse>;
  timeoutMs?: number;
}

export interface ComfortResult {
  routeM: number;
  backWayM: number;
  /** backWayM / routeM, the only thing that is logged. */
  share: number;
  runs: number;
  /** Set only when one compare was made and the new line has fewer back-way metres. */
  candidate?: { geometry: Coordinates[]; distanceM: number; backWayM: number; runs: number };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

const asResult = (m: BackWayMeasure) => ({ routeM: m.routeM, backWayM: m.backWayM, share: m.routeM > 0 ? m.backWayM / m.routeM : 0, runs: m.runs });

/**
 * Measure the back-way on the route; when it is worth it and the level allows a detour, make ONE router call that
 * steers around those ways and measure its answer against the same ways. Throws on any failure: the caller keeps the original.
 */
export async function runComfort(req: ComfortRequest, deps: ComfortDeps): Promise<ComfortResult> {
  const ms = deps.timeoutMs ?? COMFORT_STEP_TIMEOUT_MS;
  const ways = await withTimeout(deps.fetchWays(req.geometry), ms);
  // The very line Overpass searched around: past it nothing was looked at.
  const corridor = corridorLine(req.geometry);
  const original = measureBackWays(req.geometry, ways);
  const result: ComfortResult = asResult(original);
  if (req.level === "shortest" || !worthComparing(original.backWayM, original.routeM, req.night)) return result;

  const avoid = comfortAvoidPolygons(original.lines, req.waypoints);
  if (!avoid) return result;
  const res = await withTimeout(
    deps.directions({
      coordinates: req.waypoints.map(toOrsCoord),
      profile: "foot-walking",
      instructions: false,
      options: { avoid_polygons: avoid },
    }),
    ms,
  );
  const route = res.routes?.[0];
  if (!route?.geometry) return result;
  const geometry = decodePolyline(route.geometry);
  if (geometry.length < 2) return result;
  const measured = measureBackWays(geometry, ways, corridor);
  if (measured.backWayM <= original.backWayM - MIN_GAIN_M) {
    result.candidate = { geometry, distanceM: measured.routeM, backWayM: measured.backWayM, runs: measured.runs };
  }
  return result;
}
