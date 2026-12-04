import type { Coordinates, WalkPlan } from "@/lib/types";
import { buildAvoidPolygons } from "./avoid-polygons";
import type { BackWay } from "./back-ways";
import { BACK_WAY_NEAR_M } from "./back-ways";
import { localProjector } from "./route-frame";

/** "הכי קצר" never detours, "מאוזן" is the default, "רחובות ראשיים ומוארים" accepts a little more. */
export type StreetLevel = "shortest" | "balanced" | "main";
export const DEFAULT_STREET_LEVEL: StreetLevel = "balanced";

export const LEVEL_CAPS: Record<Exclude<StreetLevel, "shortest">, { maxExtraShare: number; maxExtraMin: number }> = {
  balanced: { maxExtraShare: 0.08, maxExtraMin: 4 },
  main: { maxExtraShare: 0.15, maxExtraMin: 8 },
};

/** Avoid-areas stay this far from every stop, the start and the finish, so a place down an alley is still reached. */
export const STOP_CLEARANCE_M = 40;
/** The strip around a back-way that the router is asked to stay out of. */
export const AVOID_STRIP_M = BACK_WAY_NEAR_M;
const MAX_AVOID_STRIPS = 120;
/** "Fewer back-way metres" has to be real: sampling noise between two lines is a few metres. */
export const MIN_GAIN_M = 20;

export function isStreetLevel(v: unknown): v is StreetLevel {
  return v === "shortest" || v === "balanced" || v === "main";
}

export interface ComfortMeasure {
  distanceM: number;
  backWayM: number;
  runs: number;
}

export type ComfortDecision = { accept: true; extraM: number; extraMin: number } | { accept: false; reason: string };

/**
 * Whether the comfortable route may replace the original, under the walker's level. It must have fewer back-way
 * metres, stay inside the level's caps, and still fit the walker's own time.
 */
export function decideComfort(i: {
  level: StreetLevel;
  original: ComfortMeasure;
  candidate: ComfortMeasure;
  paceMinPerKm: number;
  planTotalMinutes: number;
  availableMinutes: number;
}): ComfortDecision {
  if (i.level === "shortest") return { accept: false, reason: "level" };
  if (!(i.candidate.backWayM <= i.original.backWayM - MIN_GAIN_M)) return { accept: false, reason: "not-fewer" };
  const extraM = i.candidate.distanceM - i.original.distanceM;
  const extraMin = (extraM / 1000) * i.paceMinPerKm;
  const caps = LEVEL_CAPS[i.level];
  if (extraM > 0) {
    if (i.original.distanceM <= 0 || extraM / i.original.distanceM > caps.maxExtraShare) return { accept: false, reason: "share" };
    if (extraMin > caps.maxExtraMin) return { accept: false, reason: "minutes" };
    if (i.planTotalMinutes + extraMin > i.availableMinutes) return { accept: false, reason: "time-limit" };
  }
  return { accept: true, extraM, extraMin };
}

/**
 * Strips of AVOID_STRIP_M around the back-ways, nearest to the route first, with STOP_CLEARANCE_M kept clear around
 * each of `keep` (stops, start, finish). The cut uses the clearance plus the strip's width, so no part of a strip,
 * its edge included, comes closer than the clearance. Null when there is nothing to avoid.
 */
export function comfortAvoidPolygons(
  ways: BackWay[],
  route: Coordinates[],
  keep: Coordinates[],
): { type: "MultiPolygon"; coordinates: number[][][][] } | null {
  if (route.length < 2) return null;
  const { toXY } = localProjector(route[0]);
  const routeXY = route.map(toXY);
  const nearness = (w: BackWay) => {
    const p = toXY(w.path[Math.floor(w.path.length / 2)]);
    let best = Infinity;
    for (const r of routeXY) best = Math.min(best, Math.hypot(r.x - p.x, r.y - p.y));
    return best;
  };
  const ordered = ways.map((w) => ({ w, d: nearness(w) })).sort((a, b) => a.d - b.d);
  const polygons: number[][][][] = [];
  for (const { w } of ordered) {
    const part = buildAvoidPolygons(w.path, keep, { bufferM: AVOID_STRIP_M, keepDiskM: STOP_CLEARANCE_M + AVOID_STRIP_M });
    if (!part) continue;
    polygons.push(...part.coordinates);
    if (polygons.length >= MAX_AVOID_STRIPS) break;
  }
  return polygons.length > 0 ? { type: "MultiPolygon", coordinates: polygons.slice(0, MAX_AVOID_STRIPS) } : null;
}

/** The plan with the comfortable line and totals; the stops are the very same objects in the very same order. */
export function comfortPlan(plan: WalkPlan, geometry: Coordinates[], extraM: number, extraMin: number): WalkPlan {
  const oldWalking = plan.segments.reduce((sum, s) => sum + s.distanceMeters, 0);
  const ratio = oldWalking > 0 ? (oldWalking + extraM) / oldWalking : 1;
  return {
    ...plan,
    orderedAttractions: plan.orderedAttractions,
    segments: plan.segments.map((s) => ({ ...s, distanceMeters: s.distanceMeters * ratio, walkingMinutes: s.walkingMinutes * ratio })),
    totalDistanceMeters: plan.totalDistanceMeters + extraM,
    totalMinutes: plan.totalMinutes + extraMin,
    geometry,
  };
}

/** A comfortable route may be swapped in only for the very plan it was computed for, before the walk starts. */
export function canSwapNow(s: {
  launchedPlan: WalkPlan;
  currentPlan: WalkPlan | null;
  phase: "idle" | "planned" | "walking";
  requestId: number;
  currentRequestId: number;
}): boolean {
  return s.phase === "planned" && s.currentPlan === s.launchedPlan && s.requestId === s.currentRequestId;
}
