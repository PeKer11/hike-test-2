import type { Coordinates } from "@/lib/types";
import { closestPointOnSegment, haversineDistance } from "@/lib/utils/geo";
import { samplePath } from "@/lib/walk/route-overlap";

/**
 * Thin a polyline to at most `maxPoints` by even decimation, keeping both ends.
 * Overpass `around:` line queries take every vertex as a literal, so a 3,000
 * point route would be an unusable query; a corridor 250 m wide does not care
 * about the vertices a straight-ish street was drawn with.
 */
export function simplifyPath(path: Coordinates[], maxPoints: number): Coordinates[] {
  if (path.length <= maxPoints || maxPoints < 2) return path;
  const out: Coordinates[] = [];
  const step = (path.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(path[Math.round(i * step)]);
  }
  return out;
}

/** Spacing a line is evened to before it is thinned, so that fixes piled up where the walker stood count once. */
const THIN_STEP_M = 5;
/** A point this close to the thinned line adds nothing to it. */
const THIN_TOL_M = 2;

/**
 * Thin a line to at most `maxPoints` while keeping its shape: evened by distance, then the point farthest from the
 * line kept so far is added until the cap. Corners stay, which even decimation (`simplifyPath`) cuts across; an
 * avoid strip drawn across a corner blocks the wrong street and leaves the walked one open.
 */
export function thinPath(path: Coordinates[], maxPoints: number): Coordinates[] {
  if (path.length <= maxPoints || maxPoints < 2) return path;
  const line = [...samplePath(path, THIN_STEP_M), path[path.length - 1]];
  const farthest = (from: number, to: number) => {
    let at = -1;
    let off = THIN_TOL_M;
    for (let i = from + 1; i < to; i += 1) {
      const d = distanceToPath(line[i], [line[from], line[to]]);
      if (d > off) {
        at = i;
        off = d;
      }
    }
    return { from, to, at, off };
  };
  const kept = new Set([0, line.length - 1]);
  const spans = [farthest(0, line.length - 1)];
  while (kept.size < maxPoints) {
    const worst = spans.reduce((best, s, i) => (s.at >= 0 && (best < 0 || s.off > spans[best].off) ? i : best), -1);
    if (worst < 0) break;
    const { from, to, at } = spans[worst];
    kept.add(at);
    spans.splice(worst, 1, farthest(from, at), farthest(at, to));
  }
  return [...kept].sort((a, b) => a - b).map((i) => line[i]);
}

/** Shortest distance from `point` to the polyline, metres (Infinity if empty). */
export function distanceToPath(point: Coordinates, path: Coordinates[]): number {
  if (path.length === 0) return Number.POSITIVE_INFINITY;
  if (path.length === 1) return haversineDistance(point, path[0]);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < path.length - 1; i += 1) {
    const p = closestPointOnSegment(point, path[i], path[i + 1]);
    best = Math.min(best, haversineDistance(point, p));
  }
  return best;
}
