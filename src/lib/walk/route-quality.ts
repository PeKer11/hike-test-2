import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { distanceToPolylineM, samplePath } from "./route-overlap";
import { localProjector } from "./route-frame";

/** Spacing of the points a route is checked at. */
const STEP_M = 20;
/** A point this close to an earlier part of the route counts as the same street. */
const SAME_STREET_M = 15;
/** Route this far (along the path) behind a point is its own neighbourhood, not a repeat. */
const MIN_LOOP_M = 150;
/** The route starts and ends on the origin, so the first/last metres overlap by design. */
const ENDS_M = 60;
/** A loop that ends within this of the start counts as closed. */
const CLOSE_M = 50;
/** Against the walked track: the new line's own first and last metres, and the start's surroundings, are shared by design. */
const WALKED_ENDS_M = 80;
/**
 * Going along the walked track again means close to it, heading the same way or straight back, for a while. Looser
 * than this refuses honest routes: a crossing, or the next street over seen through GPS error.
 */
const WALKED_NEAR_M = 10;
const WALKED_ALIGNED_COS = Math.cos((30 * Math.PI) / 180);
const WALKED_MIN_RUN_M = 60;
/** The track's direction is read between fixes at least this far apart: fix to fix, GPS jitter points anywhere. */
const WALKED_CHORD_M = 20;
/** Shorter repeated runs are junction noise (a corner shared by two streets). */
const MIN_RUN_M = 40;

export interface RouteQuality {
  /** Metres between the route's end and its start. */
  endGapM: number;
  closesLoop: boolean;
  /** Kilometres walked over a street the route already used earlier. */
  repeatedKm: number;
  /** The repeated stretches, so a re-route can steer around them. */
  repeatedPaths: Coordinates[][];
  /** Kilometres walked along a street the walker asked to avoid. */
  forbiddenKm: number;
  forbiddenPaths: Coordinates[][];
}

/** Contiguous runs of flagged samples, dropping runs too short to be real (a crossing, a shared corner). */
function runsOf(samples: Coordinates[], flagged: boolean[]): Coordinates[][] {
  const runs: Coordinates[][] = [];
  let run: Coordinates[] = [];
  const flush = () => {
    if (run.length * STEP_M >= MIN_RUN_M) runs.push(run);
    run = [];
  };
  flagged.forEach((isFlagged, i) => (isFlagged ? run.push(samples[i]) : flush()));
  flush();
  return runs;
}

const km = (paths: Coordinates[][]) =>
  Math.round((paths.reduce((sum, p) => sum + p.length * STEP_M, 0) / 1000) * 10) / 10;

function chords(track: Coordinates[]): Coordinates[] {
  const out = [track[0]];
  for (const p of track) if (haversineDistance(out[out.length - 1], p) >= WALKED_CHORD_M) out.push(p);
  if (out[out.length - 1] !== track[track.length - 1]) out.push(track[track.length - 1]);
  return out;
}

/** Whether the line at `samples[i]` runs along one of the track's stretches. */
function runsAlong(samples: Coordinates[], i: number, track: Coordinates[]): boolean {
  const proj = localProjector(samples[i]);
  const from = proj.toXY(samples[Math.max(0, i - 1)]);
  const to = proj.toXY(samples[Math.min(samples.length - 1, i + 1)]);
  const heading = { x: to.x - from.x, y: to.y - from.y };
  return track.some((end, k) => {
    if (k === 0 || distanceToPolylineM(samples[i], [track[k - 1], end]) > WALKED_NEAR_M) return false;
    const a = proj.toXY(track[k - 1]);
    const b = proj.toXY(end);
    const lengths = Math.hypot(heading.x, heading.y) * Math.hypot(b.x - a.x, b.y - a.y);
    return lengths > 0 && Math.abs(heading.x * (b.x - a.x) + heading.y * (b.y - a.y)) / lengths >= WALKED_ALIGNED_COS;
  });
}

/** Only the flags in a row for at least `minM`. */
function longRuns(flagged: boolean[], minM: number): boolean[] {
  const out = flagged.map(() => false);
  let from = 0;
  for (let i = 0; i <= flagged.length; i += 1) {
    if (flagged[i]) continue;
    if ((i - from) * STEP_M >= minM) out.fill(true, from, i);
    from = i + 1;
  }
  return out;
}

/**
 * Checks the loop closes and finds the streets a route walks twice, and the
 * stretches that run along `forbidden` streets (crossing one is not a hit).
 */
export function analyzeRoute(
  geometry: Coordinates[],
  forbidden: Coordinates[][] = [],
  /** Where the walk should end. Default: where this line starts (mid-walk that is the walker, not the start). */
  /** `walked`: the street already walked; going along it again is a repeat although this line never does it twice. */
  opts: { closeTo?: Coordinates; walked?: Coordinates[] } = {},
): RouteQuality {
  if (geometry.length < 2) {
    return { endGapM: 0, closesLoop: true, repeatedKm: 0, repeatedPaths: [], forbiddenKm: 0, forbiddenPaths: [] };
  }
  const endGapM = haversineDistance(opts.closeTo ?? geometry[0], geometry[geometry.length - 1]);

  const samples = samplePath(geometry, STEP_M);
  const lookBack = Math.ceil(MIN_LOOP_M / STEP_M);
  const endSamples = Math.ceil(ENDS_M / STEP_M);
  const walked = opts.walked && opts.walked.length >= 2 ? chords(opts.walked) : null;
  const walkedSkip = Math.ceil(WALKED_ENDS_M / STEP_M);
  const start = opts.closeTo ?? geometry[0];
  const onWalked = (point: Coordinates, i: number) =>
    walked !== null &&
    i >= walkedSkip &&
    i < samples.length - walkedSkip &&
    haversineDistance(point, start) > WALKED_ENDS_M &&
    runsAlong(samples, i, walked);
  const alongWalked = longRuns(samples.map(onWalked), WALKED_MIN_RUN_M);
  const repeated = samples.map((point, i) => {
    if (alongWalked[i]) return true;
    if (i < endSamples || i >= samples.length - endSamples) return false;
    for (let j = 0; j < i - lookBack; j += 1) {
      if (haversineDistance(point, samples[j]) <= SAME_STREET_M) return true;
    }
    return false;
  });

  const repeatedPaths = runsOf(samples, repeated);
  const forbiddenPaths = forbidden.length
    ? runsOf(
        samples,
        samples.map((pt) => forbidden.some((way) => distanceToPolylineM(pt, way) <= SAME_STREET_M)),
      )
    : [];

  return {
    endGapM: Math.round(endGapM),
    closesLoop: endGapM <= CLOSE_M,
    repeatedKm: km(repeatedPaths),
    repeatedPaths,
    forbiddenKm: km(forbiddenPaths),
    forbiddenPaths,
  };
}
