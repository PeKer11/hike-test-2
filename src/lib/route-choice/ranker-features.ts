import { detectDefects, type DefectCode } from "@/lib/aligner/detectors";
import type { RouteFeatures } from "@/lib/aligner/features";

/**
 * A walk as a fixed list of numbers for the personal scorer (§16.2). Built only from RouteFeatures: no names,
 * coordinates, Google values or walker text, so a row of these may be stored with consent.
 */
const KINDS = ["landmark", "museum", "park", "food", "viewpoint", "religious", "shopping", "entertainment", "nature"] as const;
const DEFECTS: DefectCode[] = [
  "excluded_category", "off_theme", "off_preference", "time_overshoot", "time_undershoot", "retrace_on_loop",
  "back_way", "destination_as_visit", "unasked_stop", "count_mismatch", "meal_doubling", "disliked_place",
];
/** A walk ending this close to its start counts as a loop. */
const LOOP_GAP_M = 100;

export const FEATURE_NAMES: readonly string[] = [
  "logStops", "km", "timeRatio", "loop", "endGapKm", "repeatedKm", "backWayShare", "privateKm",
  ...KINDS.map((k) => `share_${k}`),
  "kindsDistinct", "foodStops", "mealDoubling", "detourHours", "maxDetourHours", "meanVote", "walkedBeforeShare", "interest", "brokenRules",
  ...DEFECTS.map((d) => `defect_${d}`),
];

/** How notable a place is from its OSM tags (ODbL, may be stored), 0..1. */
export function osmInterest(tags: Record<string, string> | undefined): number {
  if (!tags) return 0;
  let s = 0;
  if (tags.wikidata || tags.wikipedia) s += 0.5;
  if (tags.heritage) s += 0.3;
  if (tags.historic) s += 0.2;
  if (["attraction", "artwork", "viewpoint"].includes(tags.tourism ?? "")) s += 0.2;
  return Math.min(1, s);
}

export function rankerFeatures(f: RouteFeatures): number[] {
  // Somewhere to sleep or an address is where the walk ends, not a visit: it adds no stop and no kind.
  const visits = f.stops.filter((s) => !s.lodging);
  const n = visits.length;
  const share = (pred: (s: RouteFeatures["stops"][number]) => boolean) => (n ? visits.filter(pred).length / n : 0);
  const mean = (get: (s: RouteFeatures["stops"][number]) => number) => (n ? visits.reduce((a, s) => a + get(s), 0) / n : 0);
  const detours = f.stops.map((s) => s.detourMin ?? 0);
  const severity: Partial<Record<DefectCode, number>> = {};
  for (const d of detectDefects(f)) severity[d.code] = (severity[d.code] ?? 0) + d.severity;
  let doubling = 0;
  for (let i = 1; i < n; i += 1) if (visits[i].category === "food" && visits[i - 1].category === "food") doubling += 1;
  return [
    Math.log(1 + n),
    f.km,
    f.request.askedMin ? f.totalMin / f.request.askedMin : 1,
    f.endGapM <= LOOP_GAP_M ? 1 : 0,
    f.endGapM / 1000,
    f.repeatedKm,
    f.backWayShare ?? 0,
    (f.privateM ?? 0) / 1000,
    ...KINDS.map((k) => share((s) => s.category === k)),
    new Set(visits.map((s) => s.category)).size,
    visits.filter((s) => s.category === "food").length,
    doubling,
    detours.reduce((a, b) => a + b, 0) / 60,
    Math.max(0, ...detours) / 60,
    mean((s) => s.vote ?? 0),
    share((s) => s.visited),
    mean((s) => s.interest ?? 0),
    f.rules.filter((r) => r.status === "not_met").length,
    ...DEFECTS.map((d) => severity[d] ?? 0),
  ];
}
