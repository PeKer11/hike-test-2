import type { Coordinates } from "@/lib/types";
import { boundsOf, closestPointOnSegment, haversineDistance } from "@/lib/utils/geo";

/** How much of the route ahead the camera shows when the map gets shorter. */
export const AHEAD_M = 150;
/** A 150 m box is tiny: never zoom in past street level for it. */
export const REAIM_MAX_ZOOM = 19;

/**
 * The box around the walker and the next `aheadM` metres of the route in front of them. The route is the part still
 * to walk; the walker is projected on its nearest segment, so a dot beside the line does not pull the start back.
 * Null when there is no line to look along (fewer than two points).
 */
export function aheadBounds(
  route: Coordinates[] | undefined,
  position: Coordinates,
  aheadM: number = AHEAD_M,
): { north: number; south: number; east: number; west: number } | null {
  if (!route || route.length < 2) return null;
  let seg = 0;
  let best = Infinity;
  for (let i = 0; i < route.length - 1; i++) {
    const d = haversineDistance(position, closestPointOnSegment(position, route[i], route[i + 1]));
    if (d < best) {
      best = d;
      seg = i;
    }
  }
  const points: Coordinates[] = [position];
  let from = closestPointOnSegment(position, route[seg], route[seg + 1]);
  let left = aheadM;
  for (let i = seg + 1; i < route.length && left > 0; i++) {
    const to = route[i];
    const len = haversineDistance(from, to);
    if (len <= left) {
      points.push(to);
      left -= len;
    } else {
      const t = left / len;
      points.push({ lat: from.lat + (to.lat - from.lat) * t, lng: from.lng + (to.lng - from.lng) * t });
      left = 0;
    }
    from = to;
  }
  if (points.length < 2) points.push(from);
  return boundsOf(points);
}
