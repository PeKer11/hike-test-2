import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";

/**
 * Free deterministic alternatives (§16.4) made from places already found. Each returns the stop ids in order for
 * build_walk to check, or null when it has nothing to offer. Distances are straight lines: build_walk measures the real walk.
 */
export interface GenStop {
  id: string;
  category: string;
  coordinates: Coordinates;
  visitMin: number;
  /** 0..1 (or any comparable number): how worth a visit the place looks. */
  interest: number;
  /** Pinned or asked: never dropped or swapped. */
  required?: boolean;
  /** Excluded by the walker: never added. */
  excluded?: boolean;
}
export interface GenWalk {
  origin: Coordinates;
  stops: GenStop[];
  /** The walk ends where it started. */
  loop: boolean;
}

const km = (a: Coordinates, b: Coordinates) => haversineDistance(a, b) / 1000;
const points = (w: GenWalk) => [w.origin, ...w.stops.map((s) => s.coordinates), ...(w.loop ? [w.origin] : [])];
const ids = (stops: GenStop[]) => stops.map((s) => s.id);
const unused = (w: GenWalk, pool: GenStop[]) => pool.filter((p) => !p.excluded && !w.stops.some((s) => s.id === p.id));

/** Cheapest place to insert `c`: the extra km and the index it goes in at. */
function bestInsert(w: GenWalk, c: Coordinates): { extraKm: number; at: number } {
  const pts = points(w);
  let best = { extraKm: Infinity, at: w.stops.length };
  // Inserting after the last stop of a one-way walk adds just the leg out to it.
  for (let i = 0; i < pts.length; i += 1) {
    const extraKm = i + 1 < pts.length ? km(pts[i], c) + km(c, pts[i + 1]) - km(pts[i], pts[i + 1]) : km(pts[i], c);
    if (extraKm < best.extraKm) best = { extraKm, at: Math.min(i, w.stops.length) };
  }
  return best;
}

/** D+, "one more": the unused place with the best interest per extra minute that still fits the spare time. */
export function onePlus(w: GenWalk, pool: GenStop[], spareMin: number, paceMinPerKm: number): string[] | null {
  let best: { ratio: number; c: GenStop; at: number } | null = null;
  for (const c of unused(w, pool)) {
    const ins = bestInsert(w, c.coordinates);
    const extraMin = ins.extraKm * paceMinPerKm + c.visitMin;
    if (extraMin > spareMin) continue;
    const ratio = c.interest / Math.max(1, extraMin);
    if (!best || ratio > best.ratio) best = { ratio, c, at: ins.at };
  }
  if (!best) return null;
  const out = ids(w.stops);
  out.splice(best.at, 0, best.c.id);
  return out;
}

/** D-, "shorter": drop the stop that is not required and costs the biggest detour. Needs two stops or more. */
export function oneLess(w: GenWalk): string[] | null {
  if (w.stops.length < 2) return null;
  const pts = points(w);
  let best: { detour: number; i: number } | null = null;
  w.stops.forEach((s, i) => {
    if (s.required) return;
    const next = pts[i + 2];
    const detour = next ? km(pts[i], s.coordinates) + km(s.coordinates, next) - km(pts[i], next) : km(pts[i], s.coordinates);
    if (!best || detour > best.detour) best = { detour, i };
  });
  if (!best) return null;
  const drop = (best as { i: number }).i;
  return ids(w.stops.filter((_, i) => i !== drop));
}

/** Dmix: swap a stop whose kind repeats (else the last free one) for the nearest place of a kind the walk lacks. */
export function mixSwap(w: GenWalk, pool: GenStop[]): string[] | null {
  const kinds = new Set(w.stops.map((s) => s.category));
  const free = w.stops.map((s, i) => ({ s, i })).filter(({ s }) => !s.required);
  if (!free.length) return null;
  const repeated = free.filter(({ s }) => w.stops.filter((x) => x.category === s.category).length > 1);
  const { s: out, i } = (repeated.length ? repeated : free)[(repeated.length ? repeated : free).length - 1];
  const fresh = unused(w, pool).filter((c) => !kinds.has(c.category));
  if (!fresh.length) return null;
  const into = fresh.reduce((a, b) => (km(b.coordinates, out.coordinates) < km(a.coordinates, out.coordinates) ? b : a));
  const next = ids(w.stops);
  next[i] = into.id;
  return next;
}
