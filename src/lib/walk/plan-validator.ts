import type { Attraction, AttractionCategory, Coordinates, WalkPlan } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { thinPath } from "@/lib/places/path";
import { isExcludedPlace, noRepeatFor, remainingBudgetMin, type PlanState } from "@/lib/walk/plan-state";
import { analyzeRoute } from "@/lib/walk/route-quality";

/**
 * The gate every rebuilt or previewed walk passes before the walker sees it: a route that breaks what the walker
 * asked for (over their time, not a loop, a kind of place they said no to) never reaches an Approve button.
 */
export type Violation =
  /** `homeOnly`: no stop fits, and the way back alone is already longer than the time. */
  | { kind: "budget"; planMin: number; limitMin: number; homeOnly?: boolean }
  | { kind: "loop"; endGapM: number }
  /** `unchecked`: the search for another way did not finish, so one may exist. */
  | { kind: "retrace"; repeatedKm: number; unchecked?: boolean }
  | { kind: "excluded_category"; stop: string; category: AttractionCategory }
  | { kind: "excluded_place"; stop: string }
  | { kind: "missing_keep"; stop: string };

/** Minutes over a stated budget that still count as within it (rounding, a slow crossing). */
export const BUDGET_SLACK_MIN = 2;
/** A loop that ends this close to the start is closed. */
export const LOOP_CLOSE_M = 150;
/** More repeated street than this is "the same way there and back", however long the walk. */
const RETRACE_MIN_KM = 0.15;
/** A long walk's track is thinned (shape kept) before every point of the new line is measured against it. */
const WALKED_CHECK_MAX_POINTS = 600;

export function validatePlan(
  plan: WalkPlan & { routeQuality?: { closesLoop?: boolean; endGapM?: number; unchecked?: boolean } },
  s: PlanState,
  now: number,
  /** `walked`: the track walked before this line was asked for. */
  ctx: { droppedIds?: Iterable<string>; visitedIds?: Iterable<string>; walked?: Coordinates[] } = {},
): Violation[] {
  const out: Violation[] = [];
  const limit = remainingBudgetMin(s, now);
  // The server's total includes the walk home on a loop (tsp-planner adds the leg home).
  if (limit !== undefined && plan.totalMinutes > limit + BUDGET_SLACK_MIN) {
    out.push({ kind: "budget", planMin: Math.round(plan.totalMinutes), limitMin: Math.round(limit) });
  }
  const wantsNoRepeat = noRepeatFor(s) === true;
  if (s.hard.loop || wantsNoRepeat) {
    // Judged on the line itself, against the walk's real start: mid-walk the server's line starts at the walker.
    const line = plan.geometry && plan.geometry.length >= 2 ? plan.geometry : null;
    const quality = line ? analyzeRoute(line, [], { closeTo: s.start, walked: wantsNoRepeat && ctx.walked ? thinPath(ctx.walked, WALKED_CHECK_MAX_POINTS) : undefined }) : null;
    if (s.hard.loop) {
      const gap = quality?.endGapM ?? plan.routeQuality?.endGapM;
      const closes = quality ? quality.endGapM <= LOOP_CLOSE_M : (plan.routeQuality?.closesLoop ?? true);
      if (!closes) out.push({ kind: "loop", endGapM: Math.round(gap ?? 0) });
    }
    if (wantsNoRepeat && quality && quality.repeatedKm > RETRACE_MIN_KM) {
      out.push({ kind: "retrace", repeatedKm: quality.repeatedKm, ...(plan.routeQuality?.unchecked ? { unchecked: true } : {}) });
    }
  }
  // A kind the walker said no to: only a stop this change brings in (one already on the walk is theirs to drop).
  const onWalk = new Set(s.stops.map((x) => x.id));
  for (const a of plan.orderedAttractions) {
    if (!onWalk.has(a.id) && s.hard.excludedCategories.includes(a.category)) out.push({ kind: "excluded_category", stop: a.name, category: a.category });
    if (isExcludedPlace(s, a)) out.push({ kind: "excluded_place", stop: a.name });
  }
  const gone = new Set([...(ctx.droppedIds ?? []), ...(ctx.visitedIds ?? [])]);
  for (const id of s.hard.keepIds) {
    if (gone.has(id) || plan.orderedAttractions.some((a) => a.id === id)) continue;
    const stop = s.stops.find((x) => x.id === id);
    out.push({ kind: "missing_keep", stop: stop?.name ?? id });
  }
  return out;
}

/**
 * The one deterministic repair for a walk over budget: which stop to offer to drop. The lowest-scored stop that the
 * walker did not ask to keep and that this change did not just add; on a tie the last one (furthest along).
 */
export function budgetRepair(stops: Attraction[], s: PlanState, protectIds: Iterable<string> = []): Attraction | null {
  const keep = new Set([...s.hard.keepIds, ...protectIds]);
  const candidates = stops.filter((a) => !keep.has(a.id));
  if (candidates.length === 0) return null;
  return candidates.reduce((worst, a) => ((a.score ?? 0) <= (worst.score ?? 0) ? a : worst));
}
