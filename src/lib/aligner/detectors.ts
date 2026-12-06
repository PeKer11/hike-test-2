import type { RouteFeatures } from "./features";

export type DefectCode =
  | "excluded_category"
  | "off_theme"
  | "off_preference"
  | "time_overshoot"
  | "time_undershoot"
  | "retrace_on_loop"
  | "back_way"
  | "destination_as_visit"
  | "unasked_stop"
  | "count_mismatch"
  | "meal_doubling"
  | "disliked_place";

export interface Defect {
  code: DefectCode;
  stopIndex?: number;
  leg?: number;
  /** 0..1 */
  severity: number;
}

/** Share of the stops that must be of the chosen kinds when the focus is not strict (owner rule R7). */
const MIN_FOCUS_SHARE = 2 / 3;

/** The stop to drop first: not pinned, asked or visited; the biggest detour, else the last. */
function droppable(f: RouteFeatures): number | undefined {
  const free = f.stops.map((s, i) => ({ s, i })).filter(({ s }) => !s.pinned && !s.asked && !s.visited);
  if (free.length === 0) return undefined;
  return free.reduce((a, b) => ((b.s.detourMin ?? 0) >= (a.s.detourMin ?? 0) ? b : a)).i;
}

/** Deterministic defect detection. No network, no model. The owner's hard rules also stay server refusals; this is the second net. */
export function detectDefects(f: RouteFeatures): Defect[] {
  const out: Defect[] = [];
  const r = f.request;
  f.stops.forEach((s, i) => {
    if (s.excluded) out.push({ code: "excluded_category", stopIndex: i, severity: 1 });
    if (s.vote === -1) out.push({ code: "disliked_place", stopIndex: i, severity: 0.5 });
  });

  const focus = r.focusKinds ?? [];
  if (focus.length) {
    const off = f.stops.map((s, i) => ({ s, i })).filter(({ s }) => !focus.includes(s.category) && !s.pinned && !s.asked && !s.lodging);
    if (r.focusStrict) for (const { i } of off) out.push({ code: "off_theme", stopIndex: i, severity: 0.7 });
    else if (f.stops.length >= 2 && (f.stops.length - off.length) / f.stops.length < MIN_FOCUS_SHARE && off.length) out.push({ code: "off_preference", stopIndex: off[off.length - 1].i, severity: 0.4 });
  }

  if (r.askedMin) {
    if (f.totalMin > r.askedMin + Math.max(3, r.askedMin * 0.05)) {
      const i = droppable(f);
      out.push({ code: "time_overshoot", ...(i !== undefined ? { stopIndex: i } : {}), severity: Math.min(1, (f.totalMin - r.askedMin) / r.askedMin + 0.3) });
    } else if (f.totalMin < r.askedMin * 0.7) out.push({ code: "time_undershoot", severity: 0.2 });
  }

  if (r.loop && f.repeatedKm > 0.15) out.push({ code: "retrace_on_loop", severity: Math.min(1, 0.5 + f.repeatedKm) });

  if (f.backWayM !== undefined && r.streetLevel !== "shortest") {
    // "main streets" asks by day what the others ask only at night, and more at night.
    const strictness = (r.night ? 1 : 0) + (r.streetLevel === "main" ? 1 : 0);
    const maxM = [80, 40, 25][strictness];
    const maxShare = [0.1, 0.05, 0.03][strictness];
    if (f.backWayM > maxM || (f.backWayShare ?? 0) > maxShare) {
      const legs = f.stops.map((s, i) => ({ i, m: s.legBackWayM ?? 0 }));
      const worst = legs.reduce((a, b) => (b.m > a.m ? b : a), { i: 0, m: -1 });
      out.push({ code: "back_way", ...(f.stops.length ? { leg: worst.i } : {}), severity: Math.min(1, 0.3 + (f.backWayShare ?? 0)) });
    }
  }

  const last = f.stops.length - 1;
  if (last >= 0 && f.stops[last].lodging) out.push({ code: "destination_as_visit", stopIndex: last, severity: 0.6 });

  if (r.count !== undefined && f.stops.length > r.count) {
    const i = droppable(f);
    out.push({ code: "count_mismatch", ...(i !== undefined ? { stopIndex: i } : {}), severity: 0.6 });
  } else if (r.directTo) {
    const extra = f.stops.map((s, i) => ({ s, i })).filter(({ s, i }) => !s.asked && !s.pinned && i !== last && !s.lodging);
    if (extra.length) out.push({ code: "unasked_stop", stopIndex: extra[extra.length - 1].i, severity: 0.6 });
  }

  for (let i = 1; i < f.stops.length; i += 1) {
    if (f.stops[i].category === "food" && f.stops[i - 1].category === "food" && !f.stops[i].pinned && !f.stops[i].asked) out.push({ code: "meal_doubling", stopIndex: i, severity: 0.5 });
  }
  return out;
}

/** Hard rules the best-of-N filter must never let through: a rule of the verdict that is not_met. */
export const hasBrokenRule = (f: RouteFeatures): boolean => f.rules.some((r) => r.status === "not_met");
