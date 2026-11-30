import type { Coordinates } from "@/lib/types";
import { thinPath } from "@/lib/places/path";
import { haversineDistance } from "@/lib/utils/geo";
import { buildAvoidPolygons } from "./avoid-polygons";
import { analyzeRoute, type RouteQuality } from "./route-quality";
import { localProjector } from "./route-frame";
import { OrsNoRouteError } from "./ors-errors";

export type AvoidPolygons = { type: "MultiPolygon"; coordinates: number[][][][] };

/** Repeats / forbidden stretches at or below this are junction noise. */
export const ACCEPTABLE_BAD_KM = 0.05;

export interface CleanRouteResult {
  geometry: Coordinates[];
  quality: RouteQuality;
  /** Routing calls made, including the first. */
  attempts: number;
}

/**
 * Routes through `waypoints`, then improvises: while the route walks a street
 * twice (`noRepeat`) or along a forbidden street, steers the next attempt away
 * from those stretches and keeps the best result. Returns the plain route when
 * nothing is wrong or when no better route exists.
 */
export async function buildCleanRoute(opts: {
  waypoints: Coordinates[];
  route: (waypoints: Coordinates[], avoid: AvoidPolygons | null) => Promise<Coordinates[]>;
  noRepeat: boolean;
  /** Streets the walker does not want to walk along (named or dangerous); crossing one is fine. */
  forbiddenWays?: Coordinates[][];
  maxAttempts?: number;
}): Promise<CleanRouteResult> {
  const { waypoints, route, noRepeat, forbiddenWays = [], maxAttempts = 3 } = opts;
  let geometry = await route(waypoints, null);
  let quality = analyzeRoute(geometry, forbiddenWays);
  let attempts = 1;
  // What the walker asked us to avoid; a repeat only counts when noRepeat is on.
  const cost = (q: RouteQuality) => (noRepeat ? q.repeatedKm : 0) + q.forbiddenKm;
  if (cost(quality) <= ACCEPTABLE_BAD_KM) return { geometry, quality, attempts };

  let avoid = null as AvoidPolygons | null;
  let best = { geometry, quality };
  while (attempts < maxAttempts && cost(best.quality) > ACCEPTABLE_BAD_KM) {
    const strips = [...(noRepeat ? best.quality.repeatedPaths : []), ...best.quality.forbiddenPaths]
      .map((path) => buildAvoidPolygons(path, waypoints))
      .filter((p): p is AvoidPolygons => p !== null);
    if (strips.length === 0) break;
    avoid = {
      type: "MultiPolygon",
      coordinates: [...(avoid?.coordinates ?? []), ...strips.flatMap((s) => s.coordinates)],
    };
    attempts += 1;
    try {
      geometry = await route(waypoints, avoid);
    } catch {
      break; // no route avoids those streets; keep the best one found
    }
    quality = analyzeRoute(geometry, forbiddenWays);
    if (cost(quality) < cost(best.quality)) best = { geometry, quality };
  }
  return { ...best, attempts };
}

/** Router calls one loop may cost. */
const LOOP_MAX_CALLS = 7;
/** When no way home avoids the whole way out: how much of its two ends is left open, tried in this order. */
const RELAX_OPEN_M = [250, 500];
/** The most points of a line that become avoid strips. */
export const AVOID_MAX_POINTS = 150;
const VIA_MIN_OFFSET_M = 150;
const VIA_OFFSET_SHARES = [0.35, 0.6];
/** A detour that makes the whole walk longer than this (times the first closed route) is not worth it. */
const VIA_MAX_LENGTH = 1.5;

const pathM = (line: Coordinates[]) => line.reduce((sum, p, i) => sum + (i ? haversineDistance(line[i - 1], p) : 0), 0);

const merged = (a: AvoidPolygons | null, b: AvoidPolygons | null): AvoidPolygons | null =>
  a && b ? { type: "MultiPolygon", coordinates: [...a.coordinates, ...b.coordinates] } : (a ?? b);

/** A way out steered off the walked street may be this much longer than the plain one, no more. */
const OUT_MAX_LENGTH = 1.4;

/**
 * Points off the middle of the way home, on both sides of it at two distances. The side the way out did not take comes
 * first: that is where a different street is most likely.
 */
function viaPoints(from: Coordinates, to: Coordinates, wayOut: Coordinates[]): Coordinates[] {
  const proj = localProjector(from);
  const end = proj.toXY(to);
  const len = Math.hypot(end.x, end.y);
  if (len < 1) return [];
  // Positive: the way out mostly lies on the side that `side = 1` below points to.
  const lean = wayOut.reduce((sum, p) => {
    const q = proj.toXY(p);
    return sum + (q.y * end.x - q.x * end.y);
  }, 0);
  const sides = lean > 0 ? [-1, 1] : [1, -1];
  const offsets = [...new Set(VIA_OFFSET_SHARES.map((share) => Math.max(VIA_MIN_OFFSET_M, share * len)))];
  return offsets.flatMap((offset) =>
    sides.map((side) => proj.toLatLng(end.x / 2 - (side * offset * end.y) / len, end.y / 2 + (side * offset * end.x) / len)),
  );
}

/** The line without its first and last `openM` metres. */
function trimEnds(line: Coordinates[], openM: number): Coordinates[] {
  const total = pathM(line);
  let along = 0;
  return line.filter((p, i) => {
    if (i) along += haversineDistance(line[i - 1], p);
    return along > openM && along < total - openM;
  });
}

export interface LoopRouteResult extends CleanRouteResult {
  /** Metres of the way home, from the last stop back to `returnTo`. */
  closingM: number;
  /** The two lines the loop is joined from, as the router returned them. */
  parts: { out: Coordinates[]; home: Coordinates[] };
  /** The loop still repeats, and a try for another way failed (busy, timed out, out of budget): not proof there is none. */
  unchecked?: boolean;
}

/**
 * A loop that does not walk a street twice: the way out steers around `avoidTrack`, the street already walked (as it
 * comes when nothing else routes), and the way home around both. Avoiding repeats over the whole route, as
 * `buildCleanRoute` does, blocks the way out too and moves both legs to the same other street.
 */
export async function buildLoopRoute(opts: {
  origin: Coordinates;
  stops: Coordinates[];
  returnTo: Coordinates;
  avoidTrack?: Coordinates[];
  route: (waypoints: Coordinates[], avoid: AvoidPolygons | null) => Promise<Coordinates[]>;
  forbiddenWays?: Coordinates[][];
}): Promise<LoopRouteResult> {
  const { origin, stops, returnTo, avoidTrack = [], route, forbiddenWays = [] } = opts;
  let attempts = 0;
  const call = (waypoints: Coordinates[], avoid: AvoidPolygons | null) => {
    attempts += 1;
    return route(waypoints, avoid);
  };
  // The walker and each stop keep their surroundings open: a route has to be able to start and arrive there.
  const walkedStrips = buildAvoidPolygons(thinPath(avoidTrack, AVOID_MAX_POINTS), [origin, ...stops]);
  // With several stops the way out can double back on itself, so it too is first asked for with no street twice.
  const wayOut = (strips: AvoidPolygons | null, noRepeat = true) =>
    buildCleanRoute({ waypoints: [origin, ...stops], route: (w, a) => call(w, merged(strips, a)), noRepeat, forbiddenWays, maxAttempts: 2 });
  let out: CleanRouteResult;
  try {
    out = await wayOut(walkedStrips);
  } catch (error) {
    if (!walkedStrips) throw error;
    out = await wayOut(null); // only the walked street leads there; the walker is told it repeats
  }
  const retries = out.attempts - 1;
  // A long way round just to get there is worse than the walked street. No route is shorter than the straight lines,
  // so the plain one is only asked for when the steered one is long even against those.
  if ((walkedStrips || out.attempts > 1) && pathM(out.geometry) > OUT_MAX_LENGTH * pathM([origin, ...stops])) {
    try {
      const plain = await wayOut(null, false);
      if (pathM(out.geometry) > OUT_MAX_LENGTH * pathM(plain.geometry)) out = plain;
    } catch {
      // nothing plainer to compare with
    }
  }
  // The way out's own retry (to not double back) is extra: it does not take a try away from the way home.
  const budget = LOOP_MAX_CALLS + retries;
  const last = stops[stops.length - 1] ?? origin;
  const join = (closing: Coordinates[]) => {
    const geometry = [...out.geometry, ...closing.slice(1)];
    const quality = analyzeRoute(geometry, forbiddenWays, { closeTo: returnTo, walked: avoidTrack });
    return { geometry, quality, home: closing, closingM: pathM(closing), lengthM: pathM(geometry), cost: quality.repeatedKm + quality.forbiddenKm };
  };

  let failed = false; // a try that ended without an answer
  const stripsFor = (line: Coordinates[]) => buildAvoidPolygons(thinPath([...avoidTrack, ...line], AVOID_MAX_POINTS), [last, returnTo]);
  let avoid: AvoidPolygons | null = null;
  let best: ReturnType<typeof join> | null = null;
  // The whole way out first. When nothing gets home around it (a dead-end street at the start, one crossing), open
  // its two ends and keep avoiding the middle, rather than avoiding nothing.
  for (const openM of [0, ...RELAX_OPEN_M]) {
    const strips = stripsFor(openM ? trimEnds(out.geometry, openM) : out.geometry);
    if (!strips || JSON.stringify(strips) === JSON.stringify(avoid)) continue;
    avoid = strips;
    try {
      best = join(await call([last, returnTo], strips));
      break;
    } catch (error) {
      if (!(error instanceof OrsNoRouteError)) {
        failed = true;
        break;
      }
    }
  }
  if (!best) avoid = null; // nothing routes around those streets
  // The plain way home: what there is to show when no other way exists.
  best ??= join(await call([last, returnTo], null));
  const baseM = best.lengthM;
  if (best.cost > ACCEPTABLE_BAD_KM) {
    // With no strips that route, the via point is asked for around the middle of the way out.
    const viaStrips = avoid ?? stripsFor(trimEnds(out.geometry, RELAX_OPEN_M[RELAX_OPEN_M.length - 1]));
    for (const via of viaPoints(last, returnTo, out.geometry)) {
      if (attempts >= budget || best.cost <= ACCEPTABLE_BAD_KM) break;
      try {
        const tried = join(await call([last, via, returnTo], viaStrips));
        if (tried.cost < best.cost && tried.lengthM <= VIA_MAX_LENGTH * baseM) best = tried;
      } catch (error) {
        if (!(error instanceof OrsNoRouteError)) failed = true;
      }
    }
  }
  return {
    geometry: best.geometry,
    quality: best.quality,
    closingM: best.closingM,
    attempts,
    parts: { out: out.geometry, home: best.home },
    ...(failed && best.cost > ACCEPTABLE_BAD_KM ? { unchecked: true } : {}),
  };
}
