import type { Coordinates, WalkPlan } from "@/lib/types";
import { buildAvoidPolygons } from "./avoid-polygons";
import { MOUTH_M } from "./back-ways";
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
export const AVOID_STRIP_M = 6;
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
  // A much shorter line means the waypoints did not match how the original was built: not a comfort gain.
  if (i.original.distanceM > 0 && i.candidate.distanceM < i.original.distanceM * 0.95) return { accept: false, reason: "mismatch" };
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

/** `line` without its first and last `m` metres; null when nothing is left. */
function trimEnds(line: Coordinates[], m: number): Coordinates[] | null {
  const { toXY, toLatLng } = localProjector(line[0]);
  const pts = line.map(toXY);
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = cum[cum.length - 1];
  if (total <= 2 * m + 1) return null;
  const at = (d: number) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i += 1;
    const t = cum[i] === cum[i - 1] ? 0 : (d - cum[i - 1]) / (cum[i] - cum[i - 1]);
    return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
  };
  const out = [at(m)];
  for (let i = 0; i < pts.length; i += 1) if (cum[i] > m && cum[i] < total - m) out.push(pts[i]);
  out.push(at(total - m));
  return out.map((p) => toLatLng(p.x, p.y));
}

/**
 * Strips of AVOID_STRIP_M half-width along the route's OWN back-way stretches (what the measure counted), each trimmed by
 * MOUTH_M at both ends where the route turns onto or off the back-way, so the street at a junction is never blocked.
 * STOP_CLEARANCE_M is kept clear around each of `keep` (stops, start, finish): the cut uses the clearance plus the
 * strip's half-width, so no part of a strip comes closer. Null when there is nothing to avoid.
 */
export function comfortAvoidPolygons(
  runs: Coordinates[][],
  keep: Coordinates[],
): { type: "MultiPolygon"; coordinates: number[][][][] } | null {
  const polygons: number[][][][] = [];
  for (const run of runs) {
    const line = run.length >= 2 ? trimEnds(run, MOUTH_M) : null;
    if (!line) continue;
    const part = buildAvoidPolygons(line, keep, { bufferM: AVOID_STRIP_M, keepDiskM: STOP_CLEARANCE_M + AVOID_STRIP_M });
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
