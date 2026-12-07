import type { Attraction, Coordinates } from "@/lib/types";
import { closestPointOnSegment, haversineDistance } from "@/lib/utils/geo";
import { detectDeviation } from "@/lib/walk/deviation-detector";

/** Farther than this from the line and the walker is off the route: no minutes are shown. */
const ON_LINE_MAX_M = 50;
/** A stop whose best match ahead is this much worse than its best match anywhere is behind the walker. */
const BEHIND_SLACK_M = 40;

export interface StopsAhead {
  /** Meters to walk to each stop (null = unknown: off route, or the stop is behind). */
  meters: Record<string, number | null>;
  /** The segment the walker is matched to, to pass back in on the next fix. Off the line: the one passed in. */
  segmentIndex: number | null;
}

/**
 * Meters to walk from `from` to each stop: along the line from the segment the walker is matched to (a
 * window around the last match, so a loop cannot jump to its last leg), plus the walker's distance to the
 * line. A stop is looked for only ahead of the walker. Off the line, or a stop that lies behind: null.
 * Without a last match the start of the line is tried first: a loop ends where it began, and there the last leg can be
 * the nearer one. The whole line is searched only when the walker is not near the expected stretch.
 */
export function stopsAhead(
  geometry: Coordinates[],
  from: Coordinates,
  attractions: Attraction[],
  previousSegmentIndex?: number | null,
): StopsAhead {
  if (geometry.length < 2) return { meters: {}, segmentIndex: 0 };
  let dev = detectDeviation(from, geometry, previousSegmentIndex ?? 0);
  if (dev.deviationMeters > ON_LINE_MAX_M) dev = detectDeviation(from, geometry);
  const offLine = dev.deviationMeters > ON_LINE_MAX_M;
  const seg = dev.closestSegmentIndex;
  const cum: number[] = [0];
  for (let i = 1; i < geometry.length; i += 1) cum.push(cum[i - 1] + haversineDistance(geometry[i - 1], geometry[i]));
  const walkerPos = cum[seg] + haversineDistance(geometry[seg], dev.closestPointOnRoute);
  const meters: Record<string, number | null> = {};
  for (const a of attractions) {
    if (offLine) {
      meters[a.id] = null;
      continue;
    }
    let aheadD = Infinity;
    let aheadPos = 0;
    let anyD = Infinity;
    for (let i = 0; i < geometry.length - 1; i += 1) {
      const p = closestPointOnSegment(a.coordinates, geometry[i], geometry[i + 1]);
      const d = haversineDistance(a.coordinates, p);
      if (d < anyD) anyD = d;
      if (i >= seg && d < aheadD) {
        aheadD = d;
        aheadPos = cum[i] + haversineDistance(geometry[i], p);
      }
    }
    meters[a.id] = aheadD > anyD + BEHIND_SLACK_M ? null : Math.max(0, aheadPos - walkerPos) + dev.deviationMeters;
  }
  return { meters, segmentIndex: offLine ? (previousSegmentIndex ?? null) : seg };
}
