import type { OrsDirectionsRequest, OrsDirectionsResponse } from "@/lib/types/ors";
import type { Coordinates } from "@/lib/types";
import { toOrsCoord } from "@/lib/utils/geo";
import { decodePolyline } from "@/lib/utils/polyline";
import { corridorLine, measureBackWays, worthComparing, type BackWay, type BackWayMeasure } from "./back-ways";
import { anchoredWaypoints, comfortAvoidPolygons, enoughGain, type StreetLevel } from "./route-comfort";

/** Each of the two lookups (the ways, then the one compare) gets this long; past it the original simply stays. */
export const COMFORT_STEP_TIMEOUT_MS = 6000;

export interface ComfortRequest {
  /** Start, every stop in order, and the finish: what the original route was built through. */
  waypoints: Coordinates[];
  /** The original route line. */
  geometry: Coordinates[];
  level: StreetLevel;
  night: boolean;
  /**
   * The planner's own check: keep the old line's shape with router anchors, and keep house steps out of the one compare
   * when the old line walks on some. Off for the paid-shadow builder, which asks as before.
   */
  anchored?: boolean;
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
  /** Metres on closed-to-the-public ways or house steps. */
  strictM: number;
  /** Set only when one compare was made and the new line has fewer back-way metres. */
  candidate?: { geometry: Coordinates[]; distanceM: number; backWayM: number; runs: number; strictM: number };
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

const asResult = (m: BackWayMeasure) => ({ routeM: m.routeM, backWayM: m.backWayM, share: m.routeM > 0 ? m.backWayM / m.routeM : 0, runs: m.runs, strictM: m.strictM });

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
  if (req.level === "shortest" || !worthComparing(original.backWayM, original.routeM, req.night, original.strictM)) return result;

  const avoid = comfortAvoidPolygons(original.lines, req.waypoints, original.strictRuns);
  if (!avoid) return result;
  const res = await withTimeout(
    deps.directions({
      coordinates: (req.anchored ? anchoredWaypoints(req.geometry, req.waypoints, original.lines) : req.waypoints).map(toOrsCoord),
      profile: "foot-walking",
      instructions: false,
      options: { avoid_polygons: avoid, ...(req.anchored && original.stepsM > 0 ? { avoid_features: ["steps"] } : {}) },
    }),
    ms,
  );
  const route = res.routes?.[0];
  if (!route?.geometry) return result;
  const geometry = decodePolyline(route.geometry);
  if (geometry.length < 2) return result;
  const measured = measureBackWays(geometry, ways, corridor);
  if (enoughGain(original, measured)) {
    result.candidate = { geometry, distanceM: measured.routeM, backWayM: measured.backWayM, runs: measured.runs, strictM: measured.strictM };
  }
  return result;
}
