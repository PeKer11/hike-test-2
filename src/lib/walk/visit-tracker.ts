import type { Attraction, Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";

// Same order of magnitude as the POI alert radius (120 m): once the walker has
// been this close to a stop on foot, they have seen it. Slightly tighter than the
// alert radius so a POI can be announced before it counts as done.
export const VISIT_RADIUS_METERS = 100;

/**
 * Tracks which attractions the walker has already reached during the current walk.
 *
 * The signal is plain proximity to the attraction, fed from the same GPS stream
 * as the POI alerter — no dwell time, because a walker who passed within 100 m of
 * a stop should not be routed back to it either way. State is a growing Set for
 * the whole walk (it survives automatic re-plans), so it is never recomputed from
 * the position history.
 */
export class VisitTracker {
  private readonly visited = new Set<string>();

  /**
   * Call on every accepted GPS fix. Returns the ids that became visited on this
   * fix (empty on most ticks).
   */
  recordPosition(position: Coordinates, attractions: Attraction[], accuracyM?: number): string[] {
    // A stop counts only when the fix's whole error circle lies inside the radius: a 40 m fix 90 m away
    // could be anywhere from 50 to 130 m. Without an accuracy (older callers) the plain distance rules.
    const error = typeof accuracyM === "number" && Number.isFinite(accuracyM) && accuracyM > 0 ? accuracyM : 0;
    const newlyVisited: string[] = [];

    for (const attraction of attractions) {
      if (this.visited.has(attraction.id)) continue;
      if (haversineDistance(position, attraction.coordinates) + error <= VISIT_RADIUS_METERS) {
        this.visited.add(attraction.id);
        newlyVisited.push(attraction.id);
      }
    }

    return newlyVisited;
  }

  /**
   * Marks a stop done without GPS proof — the walker skipped it. Idempotent, and
   * it shares the one visited set with `recordPosition`, so a skip click and a GPS
   * fix for the same stop in the same second can only ever count once, in either
   * order. Returns true when this call is what marked it.
   */
  markVisited(attractionId: string): boolean {
    if (this.visited.has(attractionId)) return false;
    this.visited.add(attractionId);
    return true;
  }

  get visitedIds(): ReadonlySet<string> {
    return this.visited;
  }

  has(attractionId: string): boolean {
    return this.visited.has(attractionId);
  }

  /** Clears visited state — call when a new walk starts, not on a re-plan. */
  reset(): void {
    this.visited.clear();
  }
}

/** Drops already-visited entries from a list of attractions (or pinned ids). */
export function excludeVisited<T extends { id: string }>(
  items: T[],
  visitedIds: ReadonlySet<string>,
): T[] {
  return items.filter((item) => !visitedIds.has(item.id));
}
