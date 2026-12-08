import type { AttractionCategory, Coordinates } from "@/lib/types";
import { formatKm, haversineDistance } from "@/lib/utils/geo";
import { getUnits } from "@/lib/utils/units";
import type { Violation } from "@/lib/walk/plan-validator";
import { detourMinutes } from "@/lib/walk/walk-stats";

import type { ChatLang } from "./reply";

/** One place the proposal adds. `afterName` is the stop it would come after, when known. */
export interface ProposalPlace {
  name: string;
  coordinates: Coordinates;
  afterName?: string;
  /** Straight-line distance from the walker, metres. */
  distM?: number;
  category?: AttractionCategory;
  /** The Google id of a Google place: what a walk's end remembers it by. */
  placeId?: string;
  /** Google's main type of the place (hotel, hostel...), for its type line. */
  googleType?: string;
}

/**
 * What the card shows under the changes. "ready" is a real dry-run route, "estimate" a rough local figure
 * (shown with a "~"), "computing" is still waiting, "failed" and "nofit" end the card with no buttons.
 */
export type ProposalPreview =
  | { status: "computing" }
  | {
      status: "ready" | "estimate";
      minDelta: number;
      distDeltaM: number;
      /** The new walk from now: its minutes and (when a route was measured) its metres. */
      totalMin: number;
      totalDistM?: number;
      /** The time the walker asked for, when they stated one. */
      askedMin?: number;
      /** Nothing came near the asked time: this is the closest there is. */
      closest?: boolean;
      /** Short of it although there is more nearby: the fuller walks ran over the time. */
      overshot?: boolean;
      /** Places filled in to use the asked time. */
      filled?: string[];
      /** Wall-clock finish, "17:40". */
      endClock: string;
      /** True when the new total is more than the time the walker allowed. */
      overTime?: boolean;
      /** Dry-run truth: the added places that made it onto the route, and those that did not. Absent = as asked. */
      placed?: string[];
      unplaced?: string[];
      /** The stops that are off the route in the dry run (asked for, or squeezed out). Absent = as asked. */
      dropNames?: string[];
    }
  /** `uncalculated`: no route came back in time, so there is nothing to judge or approve. */
  | { status: "failed"; uncalculated?: boolean }
  | { status: "nofit"; name: string }
  /** Every place the card would add is already a stop of the walk. */
  | { status: "present"; name: string }
  /**
   * The dry run breaks what the walker asked for (time, loop, a kind of place): no Approve. `repair` is the stop to
   * offer to drop when the walk is over the stated time; `planMin` is what approving anyway would cost.
   */
  | {
      status: "violates";
      violations: Violation[];
      planMin: number;
      repair?: { id: string; name: string };
      /** The measured route's length and finish time, so "approve anyway" is not a blind choice. */
      totalDistM?: number;
      endClock?: string;
    };

const T = {
  en: {
    back: "Head back to the start",
    loopVia: (names: string) => `Loop: ${names} · back to the start`,
    sameVia: (names: string) => `Same stops: ${names}`,
    loopThrough: (names: string) => `Loop through ${names}`,
    outAndBack: (names: string) => `There and back: ${names}`,
    unchecked: "I couldn't check for another way back just now.",
    retry: "Try again",
    min: "min",
    fromNow: (m: string) => `${m} min from now`,
    asked: (m: number) => `you asked for ${m}`,
    closest: (m: string, asked: number) => `Closest: ${m} min (you asked for ${asked}), nothing else suitable nearby`,
    closestOnly: (m: string, asked: number) => `Closest: ${m} min (you asked for ${asked})`,
    uncalculated: "I couldn't work it out, try again.",
    homeOnly: (m: number) => `Just the walk back takes ${m} min.`,
    after: (x: string) => `after ${x}`,
    km: "km",
    end: "ends",
    over: "over your time",
    computing: "Calculating route…",
    failed: "I couldn't build a route with that change.",
    nofit: (n: string) => `${n} doesn't fit in the time left.`,
    present: (n: string) => `${n} is already on the walk.`,
    budget: (plan: number, limit: number) => `This needs ${plan} min, you have ${limit}.`,
    dropAsk: (n: string) => `Drop ${n}?`,
    loop: "This route doesn't end back at the start.",
    retrace: (km: string) => `I couldn't find a way back without ${km} on the same street.`,
    anyway: "Approve anyway",
    applied: (min: number, clock: string) => `${min} min · ends ${clock}`,
    excludedKind: (n: string) => `${n} is a kind of place you said no to.`,
    excludedPlace: (n: string) => `You said no to ${n}.`,
    missingKeep: (n: string) => `${n} would be dropped.`,
    dropButton: (n: string) => `Drop ${n}`,
    overButton: (m: number) => `Approve ${m} min`,
  },
  he: {
    back: "חזרה להתחלה",
    loopVia: (names: string) => `מסלול מעגלי: ${names} · חזרה להתחלה`,
    sameVia: (names: string) => `אותן עצירות: ${names}`,
    loopThrough: (names: string) => `מסלול מעגלי דרך ${names}`,
    outAndBack: (names: string) => `הלוך-חזור: ${names}`,
    unchecked: "לא הצלחתי לבדוק עכשיו דרך חזרה אחרת.",
    retry: "נסו שוב",
    min: "דק׳",
    fromNow: (m: string) => `${m} דק׳ מעכשיו`,
    asked: (m: number) => `ביקשת ${m}`,
    closest: (m: string, asked: number) => `הכי קרוב: ${m} דק׳ (ביקשת ${asked}), אין עוד מקום מתאים קרוב`,
    closestOnly: (m: string, asked: number) => `הכי קרוב: ${m} דק׳ (ביקשת ${asked})`,
    uncalculated: "לא הצלחתי לחשב, נסו שוב.",
    homeOnly: (m: number) => `רק החזרה לוקחת ${m} דק׳.`,
    after: (x: string) => `אחרי ${x}`,
    km: "ק״מ",
    end: "סיום",
    over: "מעבר לזמן",
    computing: "מחשב מסלול…",
    failed: "לא הצלחתי לבנות מסלול עם השינוי הזה.",
    nofit: (n: string) => `${n} לא נכנס בזמן שנשאר.`,
    present: (n: string) => `${n} כבר במסלול.`,
    budget: (plan: number, limit: number) => `המסלול דורש ${plan} דק׳, יש לך ${limit}.`,
    dropAsk: (n: string) => `להוריד את ${n}?`,
    loop: "המסלול לא חוזר להתחלה.",
    retrace: (km: string) => `לא מצאתי דרך חזרה בלי ללכת שוב ${km} באותו רחוב.`,
    anyway: "לאשר בכל זאת",
    applied: (min: number, clock: string) => `${min} דק׳ · סיום ${clock}`,
    excludedKind: (n: string) => `${n}: ביקשת בלי מקומות כאלה.`,
    excludedPlace: (n: string) => `ביקשת בלי ${n}.`,
    missingKeep: (n: string) => `${n} יורד מהמסלול.`,
    dropButton: (n: string) => `להוריד את ${n}`,
    overButton: (m: number) => `לאשר ${m} דק׳`,
  },
} as const;

/** What is wrong with a route, in the walker's language (code-written, never the model's words). */
export function violationText(violations: Violation[], lang: ChatLang, repairName?: string): string {
  const t = T[lang];
  const parts = violations.map((v) => {
    if (v.kind === "budget" && v.homeOnly) return t.homeOnly(v.planMin);
    if (v.kind === "budget") return t.budget(v.planMin, v.limitMin) + (repairName ? ` ${t.dropAsk(repairName)}` : "");
    if (v.kind === "loop") return t.loop;
    if (v.kind === "retrace") return v.unchecked ? t.unchecked : t.retrace(formatKm(v.repeatedKm, lang, getUnits()));
    if (v.kind === "excluded_category") return t.excludedKind(v.stop);
    if (v.kind === "excluded_place") return t.excludedPlace(v.stop);
    return t.missingKeep(v.stop);
  });
  return [...new Set(parts)].join(" ");
}

/** The violating card's two ways out: drop the offered stop, or go over the stated time on purpose. */
export function violationButtons(preview: Extract<ProposalPreview, { status: "violates" }>, lang: ChatLang): { drop: string | null; over: string | null; retry: string | null } {
  const t = T[lang];
  // Time and retracing are the walker's to give up; anything else gets no "go anyway".
  const waivable = preview.violations.length > 0 && preview.violations.every((v) => v.kind === "budget" || v.kind === "retrace");
  const retrace = preview.violations.some((v) => v.kind === "retrace");
  const unchecked = preview.violations.some((v) => v.kind === "retrace" && v.unchecked);
  return {
    drop: preview.repair ? t.dropButton(preview.repair.name) : null,
    over: waivable ? (retrace ? t.anyway : t.overButton(preview.planMin)) : null,
    retry: unchecked ? t.retry : null,
  };
}

/** Minutes over the asked time that still count as that time. */
const FIT_OVER_MIN = 2;

/** How far under the asked time a walk may be and still count as that time. */
export const fitTolerance = (askedMin: number) => Math.max(5, Math.round(0.2 * askedMin));

/**
 * Of the walks that could be built for a stated time: the longest that is not over it. All over: the shortest (the
 * gate then says it is over). `closest`: even the one picked is well short.
 */
export function pickFit<T extends { totalMinutes: number }>(candidates: T[], askedMin: number): { plan: T; closest: boolean } | null {
  if (candidates.length === 0) return null;
  const within = candidates.filter((c) => c.totalMinutes <= askedMin + FIT_OVER_MIN);
  const plan = within.length > 0 ? within.reduce((a, b) => (b.totalMinutes > a.totalMinutes ? b : a)) : candidates.reduce((a, b) => (b.totalMinutes < a.totalMinutes ? b : a));
  return { plan, closest: plan.totalMinutes < askedMin - fitTolerance(askedMin) };
}

/** What a built change says under "Updated". */
export function appliedNote(planMinutes: number, nowMs: number, lang: ChatLang): string {
  return T[lang].applied(Math.round(planMinutes), endClock(nowMs, planMinutes));
}

/** Line 1: what changes. Line 2: the numbers, or the reason there is no card to approve. */
export function proposalLines(
  p: { adds: ProposalPlace[]; dropNames: string[]; headBack: boolean; route?: { names: string[]; loop: boolean } },
  preview: ProposalPreview | undefined,
  lang: ChatLang,
): { line1: string; line2: string | null; actionable: boolean } {
  const t = T[lang];
  // A numbered dry run is the truth: only what it placed and what it dropped is on the card.
  const real = preview && (preview.status === "ready" || preview.status === "estimate") ? preview : null;
  const adds = real?.placed ? p.adds.filter((a) => real.placed!.includes(a.name)) : p.adds;
  const dropNames = real?.dropNames ?? p.dropNames;
  const routeNames = p.route ? p.route.names.filter((n) => !dropNames.includes(n)).join(" · ") : "";
  const added = [...adds.map((a) => a.name), ...(real?.filled ?? [])];
  // A loop that keeps none of the walk's stops is named by what it goes through.
  const through = p.route?.loop === true && routeNames === "" && added.length > 0;
  const parts = p.headBack
    ? [t.back]
    : p.route
      ? [
          through ? t.loopThrough(added.join(" · ")) : p.route.loop ? t.loopVia(routeNames) : t.sameVia(routeNames),
          ...(through ? [] : added.map((n) => `+ ${n}`)),
          ...dropNames.filter((n) => p.route!.names.includes(n)).map((n) => `− ${n}`),
        ]
      : [
          ...adds.map((a) => `+ ${a.name}${a.afterName ? ` (${t.after(a.afterName)})` : ""}`),
          ...dropNames.map((n) => `− ${n}`),
        ];
  // A loop whose measured line walks the same street home is not called a loop.
  const retraces = preview?.status === "violates" && preview.violations.some((v) => v.kind === "retrace" && !v.unchecked);
  const line1 = retraces && p.route?.loop ? t.outAndBack([routeNames, ...added].filter(Boolean).join(" · ")) : parts.join(" · ");
  // No preview at all (no way to compute one): the card still works, it just has no numbers.
  if (!preview) return { line1, line2: null, actionable: true };
  if (preview.status === "computing") return { line1, line2: t.computing, actionable: false };
  if (preview.status === "failed") return { line1: preview.uncalculated ? t.uncalculated : t.failed, line2: null, actionable: false };
  if (preview.status === "nofit") return { line1: t.nofit(preview.name), line2: null, actionable: false };
  if (preview.status === "present") return { line1: t.present(preview.name), line2: null, actionable: false };
  if (preview.status === "violates") {
    const numbers = preview.endClock
      ? [`${preview.planMin} ${t.min}`, ...(preview.totalDistM !== undefined ? [formatKm(preview.totalDistM / 1000, lang, getUnits())] : []), `${t.end} ${preview.endClock}`].join(" · ")
      : "";
    return { line1, line2: [violationText(preview.violations, lang, preview.repair?.name), numbers].filter(Boolean).join(" · "), actionable: false };
  }
  const approx = preview.status === "estimate" ? "~" : "";
  // The new walk's own totals, never differences: a signed number reads as the walk's length, and is not.
  const total = `${approx}${Math.round(preview.totalMin)}`;
  const closest = preview.closest === true && preview.askedMin !== undefined;
  const bits = [
    closest ? (preview.overshot ? t.closestOnly : t.closest)(total, preview.askedMin!) : t.fromNow(total),
    ...(preview.totalDistM !== undefined ? [`${approx}${formatKm(preview.totalDistM / 1000, lang, getUnits())}`] : []),
    `${t.end} ${preview.endClock}`,
    ...(preview.askedMin !== undefined && !closest ? [t.asked(preview.askedMin)] : []),
    ...(preview.overTime ? [t.over] : []),
  ];
  const line2 = [bits.join(" · "), ...(real?.unplaced ?? []).map((n) => t.nofit(n))].join(" · ");
  return { line1, line2, actionable: true };
}

type NumberedPreview = Extract<ProposalPreview, { status: "ready" | "estimate" }>;

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Wall-clock time `plusMin` minutes after `nowMs`, local, "17:40". */
export function endClock(nowMs: number, plusMin: number): string {
  const d = new Date(nowMs + Math.round(plusMin) * 60_000);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** The card's numbers from a real dry-run plan: what it costs against what is left now, on the same clock. */
export function previewFromPlan(a: {
  planMinutes: number;
  planDistM: number;
  baselineMin: number;
  baselineDistM: number;
  nowMs: number;
  allowedRemainingMin: number | null;
}): NumberedPreview {
  return {
    status: "ready",
    minDelta: Math.round(a.planMinutes - a.baselineMin),
    distDeltaM: Math.round(a.planDistM - a.baselineDistM),
    totalMin: Math.round(a.planMinutes),
    totalDistM: Math.round(a.planDistM),
    endClock: endClock(a.nowMs, a.planMinutes),
    overTime: a.allowedRemainingMin !== null && a.planMinutes > a.allowedRemainingMin,
  };
}

/** Minutes a skipped stop is assumed to save when there is no route to measure (the planner's own visit allowance). */
const SKIP_SAVES_MIN = 20;
const WINDING = 1.25;

/**
 * A rough figure for when the route could not be computed in time: each add is an out-and-back at the planned pace
 * plus a visit, each skip saves a visit. Null when there is nothing to price (head back) or no clock to add it to.
 */
export function estimatePreview(a: {
  addDistancesM: number[];
  dropCount: number;
  plannedMinPerKm: number;
  nowMs: number;
  remainingMin: number | null;
  allowedRemainingMin: number | null;
}): NumberedPreview | null {
  if (a.remainingMin === null || (a.addDistancesM.length === 0 && a.dropCount === 0)) return null;
  const minDelta =
    a.addDistancesM.reduce((sum, d) => sum + detourMinutes(d, a.plannedMinPerKm, 20), 0) - a.dropCount * SKIP_SAVES_MIN;
  const distDeltaM = Math.round(a.addDistancesM.reduce((sum, d) => sum + 2 * d * WINDING, 0));
  const total = a.remainingMin + minDelta;
  return {
    status: "estimate",
    minDelta,
    distDeltaM,
    totalMin: Math.round(total),
    endClock: endClock(a.nowMs, total),
    overTime: a.allowedRemainingMin !== null && total > a.allowedRemainingMin,
  };
}

/** What a card's numbers were computed against. */
export interface ProposalBasis {
  /** The ids of the stops still ahead, in order. */
  stopIds: string[];
  /** Bumps whenever any rebuild starts: a different route is a different question. */
  planRev: number;
  position: Coordinates;
  at: number;
}

const BASIS_MOVED_M = 60;
const BASIS_AGE_MS = 120_000;

/**
 * fresh: the preview still holds, apply it as shown. replanned: a stop was reached or a rebuild ran, so the
 * numbers are for another route (re-preview and ask again). relocated: same route, but the walker has moved on,
 * so the preview's line no longer starts under their feet (build again from here, same stops).
 */
export function basisCheck(basis: ProposalBasis, now: ProposalBasis): "fresh" | "replanned" | "relocated" {
  if (basis.planRev !== now.planRev || basis.stopIds.length !== now.stopIds.length || basis.stopIds.some((id, i) => id !== now.stopIds[i])) return "replanned";
  if (haversineDistance(basis.position, now.position) > BASIS_MOVED_M || now.at - basis.at > BASIS_AGE_MS) return "relocated";
  return "fresh";
}
