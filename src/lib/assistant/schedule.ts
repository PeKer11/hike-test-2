import { scheduleOf, scheduleRules } from "@/lib/walk/schedule-rules";
import { stopAccessRules } from "@/lib/walk/access-rules";
import type { RuleResult, Verdict } from "@/lib/walk/rule-verdict";
import type { Timeline } from "@/lib/walk/timing";
import { activeFocus } from "./focus";
import { zoneOf, type Candidate, type WalkParams } from "./state";

/**
 * The start the clock rules are judged on. The walker's own start wins; a themed walk with none starts now (the
 * accepted default). The assumed start is never written into the params: the walker did not state it.
 */
export function startFor(params: WalkParams, now = Date.now()): { startAt?: number; assumed: boolean } {
  if (params.startAt && params.startAt > now - 6 * 3600000) return { startAt: params.startAt, assumed: false };
  return activeFocus(params) ? { startAt: now, assumed: true } : { assumed: false };
}

/** Clock, opening-hours and order rules for stops in visiting order, plus the clock time of each stop. */
export function scheduleFor(params: WalkParams, stops: Candidate[], t: Timeline, now = Date.now()): { rules: RuleResult[]; schedule: Verdict["schedule"]; startAssumedAt?: number } {
  const { startAt, assumed } = startFor(params, now);
  const input = {
    timeline: t,
    stops: stops.map((c) => ({ id: c.id, name: c.name, category: c.category, hours: c.hours })),
    plans: params.stops,
    startAt,
    timeZone: zoneOf(params),
    endBy: params.endBy,
    meals: params.meals,
    order: params.order,
  };
  const access = params.access ? stopAccessRules(stops, params.access) : [];
  const timed = scheduleRules(input).map((r) => (assumed && r.rule === "open_hours" ? { ...r, detail: [r.detail, "assuming the walk starts now"].filter(Boolean).join("; ") } : r));
  return { rules: [...timed, ...access], schedule: scheduleOf(input), ...(assumed ? { startAssumedAt: startAt } : {}) };
}
