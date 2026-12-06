import type { Defect, DefectCode } from "./detectors";
import type { RouteFeatures } from "./features";

/** Hand weights (the judge-down fallback). A defect costs severity x its weight. */
export const DEFECT_WEIGHTS: Record<DefectCode, number> = {
  excluded_category: 10,
  off_theme: 4,
  off_preference: 2,
  time_overshoot: 5,
  time_undershoot: 1,
  retrace_on_loop: 6,
  back_way: 3,
  destination_as_visit: 2,
  unasked_stop: 3,
  count_mismatch: 4,
  meal_doubling: 2,
  disliked_place: 2,
};

/** Higher is better. Pure and deterministic. */
export function handScore(f: RouteFeatures, defects: Defect[]): number {
  const asked = f.request.askedMin;
  const ratioGap = asked ? Math.abs(f.totalMin / asked - 1) * 100 : 0;
  const focus = f.request.focusKinds ?? [];
  const focusShare = focus.length && f.stops.length ? f.stops.filter((s) => focus.includes(s.category)).length / f.stops.length : 0;
  const meanVote = f.stops.length ? f.stops.reduce((a, s) => a + (s.vote ?? 0), 0) / f.stops.length : 0;
  const penalty = defects.reduce((a, d) => a + d.severity * DEFECT_WEIGHTS[d.code], 0);
  return -penalty - 0.02 * ratioGap - 0.5 * (f.backWayShare ?? 0) + 0.3 * focusShare + 0.2 * meanVote;
}
