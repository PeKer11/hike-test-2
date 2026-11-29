import type { Attraction, AttractionCategory, WalkPlan } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { isExcludedPlace, remainingBudgetMin, type PlanState } from "@/lib/walk/plan-state";

/**
 * The gate every rebuilt or previewed walk passes before the walker sees it: a route that breaks what the walker
 * asked for (over their time, not a loop, a kind of place they said no to) never reaches an Approve button.
 */
export type Violation =
  | { kind: "budget"; planMin: number; limitMin: number }
  | { kind: "loop"; endGapM: number }
  | { kind: "excluded_category"; stop: string; category: AttractionCategory }
  | { kind: "excluded_place"; stop: string }
  | { kind: "missing_keep"; stop: string };

/** Minutes over a stated budget that still count as within it (rounding, a slow crossing). */
export const BUDGET_SLACK_MIN = 2;
/** A loop that ends this close to the start is closed. */
export const LOOP_CLOSE_M = 150;

export function validatePlan(
  plan: WalkPlan & { routeQuality?: { closesLoop?: boolean; endGapM?: number } },
  s: PlanState,
  now: number,
  ctx: { droppedIds?: Iterable<string>; visitedIds?: Iterable<string> } = {},
): Violation[] {
  const out: Violation[] = [];
  const limit = remainingBudgetMin(s, now);
  // The server's total includes the walk home on a loop (tsp-planner adds the leg home).
  if (limit !== undefined && plan.totalMinutes > limit + BUDGET_SLACK_MIN) {
    out.push({ kind: "budget", planMin: Math.round(plan.totalMinutes), limitMin: Math.round(limit) });
  }
  if (s.hard.loop) {
    const end = plan.geometry?.[plan.geometry.length - 1];
    const gap = plan.routeQuality?.endGapM ?? (end ? haversineDistance(end, s.start) : undefined);
    const closes = plan.routeQuality?.closesLoop ?? (gap !== undefined ? gap <= LOOP_CLOSE_M : true);
    if (!closes) out.push({ kind: "loop", endGapM: Math.round(gap ?? 0) });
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
