import type { Attraction, AttractionCategory, Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";

/**
 * The walk's own memory: what the walker asked for (hard constraints), the stops it has now and the stops it began
 * with. The chat log is for tone; this is the source of truth for "the same places", "a loop", "no gardens" and
 * "half an hour". Pure and deterministic (docs/MEMORY-RECSYS-REDESIGN-PLAN-2026-11-29.md §2.1).
 */
export interface PlanStop {
  id: string;
  name: string;
  coordinates: Coordinates;
  category: AttractionCategory;
}

export interface PlaceRef {
  id?: string;
  name: string;
  coordinates: Coordinates;
  category?: AttractionCategory;
}

export interface PlanConstraints {
  /** A stated time limit: `minutes` counted from `fromMs`. */
  budget?: { minutes: number; fromMs: number };
  loop?: boolean;
  /** Not the same street twice. Unset: follows `loop`. False: the walker accepted walking a street again. */
  noRepeat?: boolean;
  keepIds: string[];
  excludedCategories: AttractionCategory[];
  excludedPlaces: Array<{ id?: string; name: string; coordinates?: Coordinates }>;
}

export interface PlanState {
  v: 1;
  start: Coordinates;
  hard: PlanConstraints;
  soft: { preferCategories: AttractionCategory[] };
  stops: PlanStop[];
  /** The stops the walk began with: what "the same places as before" goes back to. */
  baseline: PlanStop[];
  /** Stops the walker took off on purpose: "the same places" does not bring them back. */
  removedIds: string[];
  log: Array<{ at: number; op: PlanOp; outcome: "applied" | "rejected"; note?: string }>;
}

export type PlanOp =
  | { op: "add"; place: PlaceRef }
  | { op: "remove"; stopNo: number }
  | { op: "replace"; stopNo: number; place?: PlaceRef; category?: AttractionCategory }
  | { op: "exclude_category"; category: AttractionCategory }
  | { op: "exclude_place"; stopNo?: number; place?: PlaceRef }
  | { op: "set_budget"; minutes: number }
  | { op: "set_loop"; on: boolean }
  | { op: "set_no_repeat"; on: boolean }
  | { op: "keep_same_places" }
  | { op: "head_back" }
  | { op: "relax"; what: "budget" | "loop" | "no_repeat" | "exclusions" };

const LOG_CAP = 20;
/** Two places this close are one place (the planner's own rule for chat adds). */
export const SAME_PLACE_M = 40;
const BUDGET_MIN = 5;
const BUDGET_MAX = 600;

const toStop = (a: Pick<Attraction, "id" | "name" | "coordinates" | "category">): PlanStop => ({
  id: a.id,
  name: a.name,
  coordinates: a.coordinates,
  category: a.category,
});

export function seedPlanState(
  plan: { orderedAttractions: Attraction[] },
  input: { origin: Coordinates; maxEndDistanceFromOriginMeters?: number },
  now: number,
  opts: { budgetMin?: number } = {},
): PlanState {
  const stops = plan.orderedAttractions.map(toStop);
  return {
    v: 1,
    start: input.origin,
    hard: {
      ...(opts.budgetMin !== undefined ? { budget: { minutes: clampBudget(opts.budgetMin), fromMs: now } } : {}),
      ...(input.maxEndDistanceFromOriginMeters === 0 ? { loop: true } : {}),
      keepIds: [],
      excludedCategories: [],
      excludedPlaces: [],
    },
    soft: { preferCategories: [] },
    stops,
    baseline: stops,
    removedIds: [],
    log: [],
  };
}

/** The walk's stops after a rebuild landed: the state follows the route the walker is really on. */
export function withStops(s: PlanState, attractions: Attraction[]): PlanState {
  return { ...s, stops: attractions.map(toStop) };
}

const clampBudget = (m: number) => Math.min(BUDGET_MAX, Math.max(BUDGET_MIN, Math.round(m)));

function samePlace(a: { id?: string; coordinates?: Coordinates }, b: { id?: string; coordinates?: Coordinates }): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  return !!a.coordinates && !!b.coordinates && haversineDistance(a.coordinates, b.coordinates) <= SAME_PLACE_M;
}

export function isExcludedPlace(s: PlanState, p: { id?: string; coordinates?: Coordinates }): boolean {
  return s.hard.excludedPlaces.some((x) => samePlace(x, p));
}

/** Why a place may not be added, or null. */
function refuseAdd(s: PlanState, place: PlaceRef): string | null {
  if (place.category && s.hard.excludedCategories.includes(place.category)) return `excluded category ${place.category}`;
  if (isExcludedPlace(s, place)) return "excluded place";
  return null;
}

const placeId = (p: PlaceRef) => p.id ?? `chat-${Math.round(p.coordinates.lat * 1e5)}-${Math.round(p.coordinates.lng * 1e5)}`;
const placeStop = (p: PlaceRef): PlanStop => ({ id: placeId(p), name: p.name, coordinates: p.coordinates, category: p.category ?? "other" });

/** One op: the new state, or why it was refused (the state is then unchanged). */
function applyOne(s: PlanState, o: PlanOp, now: number, visited: Set<string>): PlanState | string {
  const hard = s.hard;
  switch (o.op) {
    case "add": {
      const why = refuseAdd(s, o.place);
      if (why) return why;
      if (s.stops.some((x) => samePlace(x, { id: o.place.id, coordinates: o.place.coordinates }))) return "already a stop";
      const stop = placeStop(o.place);
      return { ...s, stops: [...s.stops, stop], hard: { ...hard, keepIds: [...new Set([...hard.keepIds, stop.id])] } };
    }
    case "remove": {
      const stop = s.stops[o.stopNo - 1];
      if (!stop) return "no such stop";
      return {
        ...s,
        stops: s.stops.filter((x) => x !== stop),
        removedIds: [...new Set([...s.removedIds, stop.id])],
        hard: { ...hard, keepIds: hard.keepIds.filter((id) => id !== stop.id) },
      };
    }
    case "replace": {
      const stop = s.stops[o.stopNo - 1];
      if (!stop) return "no such stop";
      // A category alone needs discovery to pick the place; the walk turn does that (P5).
      if (!o.place) return "needs a place";
      const why = refuseAdd(s, o.place);
      if (why) return why;
      const next = placeStop(o.place);
      return {
        ...s,
        stops: s.stops.map((x) => (x === stop ? next : x)),
        removedIds: [...new Set([...s.removedIds, stop.id])],
        hard: { ...hard, keepIds: [...new Set([...hard.keepIds.filter((id) => id !== stop.id), next.id])] },
      };
    }
    case "exclude_category":
      return hard.excludedCategories.includes(o.category) ? s : { ...s, hard: { ...hard, excludedCategories: [...hard.excludedCategories, o.category] } };
    case "exclude_place": {
      const ref = o.place ?? (o.stopNo !== undefined ? s.stops[o.stopNo - 1] : undefined);
      if (!ref) return "no such place";
      if (isExcludedPlace(s, ref)) return s;
      return { ...s, hard: { ...hard, excludedPlaces: [...hard.excludedPlaces, { id: ref.id, name: ref.name, coordinates: ref.coordinates }] } };
    }
    case "set_budget":
      if (!Number.isFinite(o.minutes) || o.minutes <= 0) return "bad minutes";
      return { ...s, hard: { ...hard, budget: { minutes: clampBudget(o.minutes), fromMs: now } } };
    case "set_loop": {
      // The stops stay exactly as they are: a loop is a way of walking them, not a new walk.
      // To the walker "circular" also means a different way back, so asking for one drops an earlier "retracing is fine".
      const { noRepeat: _was, ...rest } = hard;
      return { ...s, hard: { ...rest, loop: o.on, ...(o.on ? { noRepeat: true } : {}) } };
    }
    case "set_no_repeat":
      return { ...s, hard: { ...hard, noRepeat: o.on } };
    case "keep_same_places": {
      const gone = new Set([...visited, ...s.removedIds]);
      return { ...s, stops: s.baseline.filter((x) => !gone.has(x.id)) };
    }
    case "head_back":
      return { ...s, stops: [] };
    case "relax":
      if (o.what === "budget") {
        const { budget: _drop, ...rest } = hard;
        return { ...s, hard: rest };
      }
      if (o.what === "loop") {
        const { noRepeat: _was, ...rest } = hard;
        return { ...s, hard: { ...rest, loop: false } };
      }
      if (o.what === "no_repeat") return { ...s, hard: { ...hard, noRepeat: false } };
      return { ...s, hard: { ...hard, excludedCategories: [], excludedPlaces: [] } };
  }
}

/** Applies the ops in order. A refused op changes nothing and is logged; the rest still apply. */
export function applyOps(
  s: PlanState,
  ops: PlanOp[],
  now: number,
  ctx: { visitedIds?: Iterable<string> } = {},
): { state: PlanState; rejected: Array<{ op: PlanOp; why: string }> } {
  const visited = new Set(ctx.visitedIds ?? []);
  const rejected: Array<{ op: PlanOp; why: string }> = [];
  let state = s;
  const log = [...s.log];
  for (const op of ops) {
    const next = applyOne(state, op, now, visited);
    if (typeof next === "string") {
      rejected.push({ op, why: next });
      log.push({ at: now, op, outcome: "rejected", note: next });
    } else {
      state = next;
      log.push({ at: now, op, outcome: "applied" });
    }
  }
  return { state: { ...state, log: log.slice(-LOG_CAP) }, rejected };
}

/** Whether the router is asked not to walk a street twice: true, false (the walker said retracing is fine) or no opinion. */
export function noRepeatFor(s: PlanState): boolean | undefined {
  return s.hard.noRepeat ?? (s.hard.loop ? true : undefined);
}

/** Minutes left of a stated budget at `now`, or undefined when the walker stated none. */
export function remainingBudgetMin(s: PlanState, now: number): number | undefined {
  const b = s.hard.budget;
  return b ? Math.max(0, b.minutes - (now - b.fromMs) / 60_000) : undefined;
}

/** What the walk chat sends the server about the plan: names and words only (the server clamps it again). */
export interface PlanWire {
  baseline: string[];
  loop: boolean;
  budgetLeftMin?: number;
  excludedCategories: AttractionCategory[];
  excludedPlaces: string[];
  log: string[];
}

/** The stops "the same places as before" brings back: the baseline minus visited and removed stops. */
export function sameStops(s: PlanState, visitedIds: Iterable<string> = []): PlanStop[] {
  const gone = new Set([...visitedIds, ...s.removedIds]);
  return s.baseline.filter((x) => !gone.has(x.id));
}

const opWords = (o: PlanOp): string => {
  switch (o.op) {
    case "add": return `add ${o.place.name}`;
    case "remove": return `remove stop ${o.stopNo}`;
    case "replace": return `replace stop ${o.stopNo}`;
    case "exclude_category": return `no ${o.category}`;
    case "exclude_place": return `not ${o.place?.name ?? `stop ${o.stopNo}`}`;
    case "set_budget": return `time limit ${o.minutes} min`;
    case "set_loop": return o.on ? "loop" : "not a loop";
    case "set_no_repeat": return o.on ? "no street twice" : "retracing is fine";
    case "relax": return `relax ${o.what}`;
    default: return o.op.replace(/_/g, " ");
  }
};

export function planWire(s: PlanState, now: number): PlanWire {
  const left = remainingBudgetMin(s, now);
  return {
    baseline: s.baseline.map((x) => x.name),
    loop: s.hard.loop === true,
    ...(left !== undefined ? { budgetLeftMin: Math.round(left) } : {}),
    excludedCategories: s.hard.excludedCategories,
    excludedPlaces: s.hard.excludedPlaces.map((x) => x.name),
    log: s.log.slice(-5).map((l) => `${opWords(l.op)}${l.outcome === "rejected" ? " (refused)" : ""}`),
  };
}
