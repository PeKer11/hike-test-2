import type { Coordinates } from "@/lib/types";
import { metresPerPixel } from "@/lib/map/place-clusters";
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

/**
 * The zoom at which, with `centre` (the walker) in the middle of the map, all of `bounds` lies within `half.x` px
 * left/right and `half.y` px up/down. `preferred` if it already fits; otherwise the nearest lower whole zoom that does,
 * never below `min` and never above `preferred`.
 */
export function zoomToShow(
  bounds: { north: number; south: number; east: number; west: number },
  centre: Coordinates,
  preferred: number,
  half: { x: number; y: number },
  min = 15,
): number {
  const dx = Math.max(Math.abs(bounds.east - centre.lng), Math.abs(centre.lng - bounds.west)) * 111_320 * Math.cos((centre.lat * Math.PI) / 180);
  const dy = Math.max(Math.abs(bounds.north - centre.lat), Math.abs(centre.lat - bounds.south)) * 111_320;
  const fits = (z: number) => {
    const m = metresPerPixel(centre.lat, z);
    return dx / m <= half.x && dy / m <= half.y;
  };
  let z = preferred;
  while (!fits(z) && z > min) z = Math.max(Math.ceil(z) - 1, min);
  return Math.min(z, preferred);
}
