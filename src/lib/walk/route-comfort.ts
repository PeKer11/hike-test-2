import type { Coordinates, WalkPlan } from "@/lib/types";
import { buildAvoidPolygons } from "./avoid-polygons";
import { MOUTH_M } from "./back-ways";
import { localProjector } from "./route-frame";
import { distanceToPolylineM } from "./route-overlap";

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
  /** Metres on closed-to-the-public ways or house steps. */
  strictM?: number;
  /** Kilometres of street walked twice (route-quality's measure, the one the no-repeat rule uses). */
  repeatedKm?: number;
  /** The line ends where it started (only meaningful for a loop). */
  closesLoop?: boolean;
}

/** Closed ways and house steps count for any removal this big, however small the total gain. */
export const MIN_STRICT_GAIN_M = 5;

/**
 * Fewer back-way metres by at least MIN_GAIN_M, or, when the original walks on closed ways or house steps, fewer of
 * those (by at least MIN_STRICT_GAIN_M) without more back-way overall: short stretches must not hide behind the noise floor.
 */
export function enoughGain(original: { backWayM: number; strictM?: number }, candidate: { backWayM: number; strictM?: number }): boolean {
  if (candidate.backWayM <= original.backWayM - MIN_GAIN_M) return true;
  const o = original.strictM ?? 0;
  return o > 0 && candidate.backWayM <= original.backWayM && (candidate.strictM ?? 0) <= o - Math.min(MIN_STRICT_GAIN_M, o);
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
  if (!enoughGain(i.original, i.candidate)) return { accept: false, reason: "not-fewer" };
  // A way around an alley must not bring a street walked twice, nor leave a loop open.
  if ((i.candidate.repeatedKm ?? 0) > (i.original.repeatedKm ?? 0)) return { accept: false, reason: "repeats" };
  if (i.original.closesLoop === true && i.candidate.closesLoop === false) return { accept: false, reason: "loop" };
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

function lineLengthM(line: Coordinates[]): number {
  const { toXY } = localProjector(line[0]);
  const pts = line.map(toXY);
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return len;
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
  /** Per run: closed ways and house steps, which are short, so only a quarter comes off each end instead of MOUTH_M. */
  strict: boolean[] = [],
): { type: "MultiPolygon"; coordinates: number[][][][] } | null {
  const polygons: number[][][][] = [];
  for (const [i, run] of runs.entries()) {
    const mouth = strict[i] ? Math.min(MOUTH_M, lineLengthM(run) / 4) : MOUTH_M;
    const line = run.length >= 2 ? trimEnds(run, mouth) : null;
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

/** Router anchors every this many metres along the original line. */
export const ANCHOR_SPACING_M = 250;
/** The router takes 50 coordinates; the stops and the two ends are among them. */
const MAX_ROUTER_COORDS = 50;
const MAX_ANCHORS = 45;
/** An anchor this near a back-way stretch is left out: the router must be free to leave the alley there. */
export const ANCHOR_CLEAR_M = 30;

/**
 * The router's coordinates for the one compare: the stops in order (start and finish included), with anchor points taken
 * from the original line between them (about every ANCHOR_SPACING_M, at most 45), none near a back-way stretch. The
 * new line then keeps the old line's shape, a loop's return leg included, and only the bad piece changes.
 */
export function anchoredWaypoints(geometry: Coordinates[], waypoints: Coordinates[], avoidLines: Coordinates[][]): Coordinates[] {
  if (geometry.length < 2 || waypoints.length < 2) return waypoints;
  const { toXY } = localProjector(geometry[0]);
  const pts = geometry.map(toXY);
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = cum[cum.length - 1];

  // Where each waypoint sits on the line, moving forward only: the first pass close to it, not a later pass over the same spot.
  const wp = waypoints.map(toXY);
  const idx: number[] = [0];
  for (let k = 1; k < wp.length - 1; k += 1) {
    const from = idx[k - 1];
    let best = Infinity;
    for (let i = from; i < pts.length; i += 1) best = Math.min(best, Math.hypot(pts[i].x - wp[k].x, pts[i].y - wp[k].y));
    let at = from;
    for (let i = from; i < pts.length; i += 1) {
      if (Math.hypot(pts[i].x - wp[k].x, pts[i].y - wp[k].y) <= best + 15) {
        at = i;
        break;
      }
    }
    idx.push(at);
  }
  idx.push(pts.length - 1);

  const budget = Math.max(0, Math.min(MAX_ANCHORS, MAX_ROUTER_COORDS - waypoints.length));
  const spacing = Math.max(ANCHOR_SPACING_M, total / Math.max(1, budget));
  const { toLatLng } = localProjector(geometry[0]);
  const pointAt = (d: number): Coordinates => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i += 1;
    const t = cum[i] === cum[i - 1] ? 0 : (d - cum[i - 1]) / (cum[i] - cum[i - 1]);
    return toLatLng(pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t);
  };

  const out: Coordinates[] = [];
  let used = 0;
  for (let k = 0; k < waypoints.length; k += 1) {
    out.push(waypoints[k]);
    if (k === waypoints.length - 1) break;
    const from = cum[idx[k]];
    const to = cum[idx[k + 1]];
    for (let d = from + spacing; d < to - spacing / 2 && used < budget; d += spacing) {
      const p = pointAt(d);
      if (avoidLines.some((l) => l.length >= 2 && distanceToPolylineM(p, l) <= ANCHOR_CLEAR_M)) continue;
      out.push(p);
      used += 1;
    }
  }
  return out;
}
