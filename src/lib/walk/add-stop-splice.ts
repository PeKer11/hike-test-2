import type { Attraction, Coordinates, WalkPlan } from "@/lib/types";
import { accessBody } from "@/lib/walk/active-access";
import { closestPointOnSegment, haversineDistance } from "@/lib/utils/geo";
import { analyzeRoute } from "./route-quality";
import { cumulativeDistances } from "./walk-stats";

/** A place farther than this from the route line is not "on the way": the walk is rebuilt instead. */
export const SPLICE_MAX_OFF_LINE_M = 600;
/** How far along the line, each side of the place, the new piece may start and end: a tight patch, then a wider one. */
export const SPLICE_SPANS_M = [120, 400] as const;
const MIN_REPLACED_M = 20;
const ROUTE_TIMEOUT_MS = 15_000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** A walking route from `from` through `via` to `to`, or null. */
export type ViaRouter = (from: Coordinates, via: Coordinates, to: Coordinates) => Promise<{ geometry: Coordinates[]; distanceM: number } | null>;

/** The free router (`/api/walk-options`, ORS directions): one "via" route, no matrix, no model. */
export function orsViaRouter(doFetch: FetchLike = (input, init) => fetch(input, init)): ViaRouter {
  return async (from, via, to) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ROUTE_TIMEOUT_MS);
    try {
      const res = await doFetch("/api/walk-options", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...accessBody(),
          origin: from,
          endAnchor: to,
          walked: [],
          options: [{ theme: "nature", mode: "via", stops: [via], score: 0 }],
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { options?: Array<{ geometry?: Coordinates[]; distanceM?: number }> };
      const pick = data.options?.[0];
      return pick && Array.isArray(pick.geometry) && pick.geometry.length >= 2 && typeof pick.distanceM === "number"
        ? { geometry: pick.geometry, distanceM: pick.distanceM }
        : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Where on the line `point` is closest: metres along the line, and metres away from it. */
export function locateOnLine(line: Coordinates[], point: Coordinates, fromPos = 0): { pos: number; distM: number } {
  const cum = cumulativeDistances(line);
  let best = { pos: 0, distM: Infinity };
  for (let i = 0; i < line.length - 1; i += 1) {
    if (cum[i + 1] < fromPos) continue;
    const proj = closestPointOnSegment(point, line[i], line[i + 1]);
    const distM = haversineDistance(point, proj);
    if (distM < best.distM) best = { pos: cum[i] + haversineDistance(line[i], proj), distM };
  }
  return best;
}

function pointAt(line: Coordinates[], cum: number[], pos: number): Coordinates {
  const s = Math.max(0, Math.min(cum[cum.length - 1], pos));
  let i = 0;
  while (i < line.length - 2 && cum[i + 1] < s) i += 1;
  const span = cum[i + 1] - cum[i];
  const t = span === 0 ? 0 : (s - cum[i]) / span;
  return { lat: line[i].lat + t * (line[i + 1].lat - line[i].lat), lng: line[i].lng + t * (line[i + 1].lng - line[i].lng) };
}

/** `line` with the stretch between two positions replaced by `piece`. */
export function spliceLine(line: Coordinates[], fromPos: number, toPos: number, piece: Coordinates[]): Coordinates[] {
  const cum = cumulativeDistances(line);
  const before = line.filter((_, i) => cum[i] < fromPos);
  const after = line.filter((_, i) => cum[i] > toPos);
  return [...before, ...piece, ...after];
}

/** Where each stop sits along the line, in walking order (a stop is looked for no earlier than the one before it). */
function stopPositions(line: Coordinates[], stops: Attraction[]): number[] {
  let last = 0;
  return stops.map((s) => (last = locateOnLine(line, s.coordinates, Math.max(0, last - 30)).pos));
}

/** Index to insert a stop at `pos`: before the first stop that comes later; a finish stays last. */
export function insertIndexFor(stops: Attraction[], positions: number[], pos: number): number {
  const later = positions.findIndex((p) => p > pos);
  const idx = later === -1 ? stops.length : later;
  const finishLast = stops.length > 0 && stops[stops.length - 1].tags?.destination === "1";
  return finishLast ? Math.min(idx, stops.length - 1) : idx;
}

export interface SplicedWalk {
  plan: WalkPlan;
  geometry: Coordinates[];
  /** Metres the new line is longer than the one it replaces. */
  addedM: number;
  repeatedKm: number;
}

/**
 * The walk with `place` added and the route line kept: only the stretch around the place is re-routed (free router,
 * anchor before -> place -> anchor after). Tries a tight and a wider stretch and keeps the one that repeats the least
 * street, then the shortest. Null (caller rebuilds the walk as before) when there is no line to keep, the place is far
 * from it, the plan's legs do not pair with its stops, or the router has no route.
 */
export async function spliceStopIntoWalk(
  plan: WalkPlan,
  place: Attraction,
  walkingPaceMinPerKm: number,
  route: ViaRouter,
): Promise<SplicedWalk | null> {
  const line = plan.geometry ?? [];
  if (line.length < 2 || plan.orderedAttractions.length === 0 || plan.segments.length !== plan.orderedAttractions.length) return null;
  const cum = cumulativeDistances(line);
  const total = cum[cum.length - 1];
  const here = locateOnLine(line, place.coordinates);
  if (here.distM > SPLICE_MAX_OFF_LINE_M) return null;

  const built = await Promise.all(
    SPLICE_SPANS_M.map(async (span) => {
      const fromPos = Math.max(0, here.pos - span);
      const toPos = Math.min(total, here.pos + span);
      if (toPos - fromPos < MIN_REPLACED_M) return null;
      const piece = await route(pointAt(line, cum, fromPos), place.coordinates, pointAt(line, cum, toPos));
      if (!piece) return null;
      const geometry = spliceLine(line, fromPos, toPos, piece.geometry);
      return { geometry, addedM: piece.distanceM - (toPos - fromPos), repeatedKm: analyzeRoute(geometry).repeatedKm };
    }),
  );
  const best = built
    .filter((b): b is NonNullable<typeof b> => b !== null)
    .sort((a, b) => a.repeatedKm - b.repeatedKm || a.addedM - b.addedM)[0];
  if (!best) return null;

  const oldPositions = stopPositions(line, plan.orderedAttractions);
  const idx = insertIndexFor(plan.orderedAttractions, oldPositions, here.pos);
  const orderedAttractions = [...plan.orderedAttractions.slice(0, idx), place, ...plan.orderedAttractions.slice(idx)];
  const newPositions = stopPositions(best.geometry, orderedAttractions);
  const legM = (i: number) => newPositions[i] - (i === 0 ? 0 : newPositions[i - 1]);
  const minutesFor = (m: number) => (m / 1000) * walkingPaceMinPerKm;
  const old = plan.segments[idx];
  const segments = [...plan.segments];
  if (old) {
    segments.splice(
      idx,
      1,
      { ...old, to: place, distanceMeters: legM(idx), walkingMinutes: minutesFor(legM(idx)) },
      { from: place, to: old.to, distanceMeters: legM(idx + 1), walkingMinutes: minutesFor(legM(idx + 1)) },
    );
  } else {
    const prev = plan.orderedAttractions[plan.orderedAttractions.length - 1];
    segments.push({ from: prev, to: place, distanceMeters: legM(idx), walkingMinutes: minutesFor(legM(idx)) });
  }
  const deltaM = cumulativeDistances(best.geometry).slice(-1)[0] - total;
  return {
    plan: {
      ...plan,
      orderedAttractions,
      segments,
      geometry: best.geometry,
      totalDistanceMeters: plan.totalDistanceMeters + deltaM,
      totalMinutes: plan.totalMinutes + minutesFor(deltaM) + place.avgVisitMinutes,
    },
    geometry: best.geometry,
    addedM: best.addedM,
    repeatedKm: best.repeatedKm,
  };
}
