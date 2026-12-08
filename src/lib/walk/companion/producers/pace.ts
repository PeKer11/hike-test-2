import type { AttractionCategory } from "@/lib/types";

import type { Answer, Candidate } from "../companion-types";

export interface PaceStop {
  id: string;
  name: string;
  pinned?: boolean;
  /** What the app knows of the stop; absent in older callers. */
  category?: AttractionCategory;
  /** A park, viewpoint ...: not worth reaching in the dark. */
  dayOnly?: boolean;
  /** Minutes from now until the walker reaches it. */
  arriveMin?: number | null;
  /** Walking metres saved by dropping it. */
  savedM?: number;
}

/** One place the fast walker may add. `costMin` is the place's own cost: detour plus the visit. */
export interface AddOffer {
  id: string;
  name: string;
  detourMin: number;
  costMin?: number;
  category?: AttractionCategory;
}

export interface PaceProducerInput {
  advice: "slow" | "fast";
  currentPaceMinPerKm: number;
  plannedPaceMinPerKm: number;
  /** Minutes the plan still has left at the planned pace. */
  remainingPlannedMin: number;
  /**
   * Minutes the walker is ahead of the time they set (positive) or over it (negative):
   * the budget left minus the time to finish at their real speed. When given, the
   * question's numbers come from this and not from scaling `remainingPlannedMin` by the
   * pace ratio, which was wrong whenever that value already included the real speed or
   * a stop's visit minutes (it said "add 33 min" for a 15-min overrun).
   */
  spareMin?: number;
  /** Stops still ahead, in visit order. */
  remainingStops: PaceStop[];
  /**
   * Slow only: the stop to offer for dropping (chosen by taste, see `chooseShortenStop`); absent = the last unpinned one.
   */
  dropStopId?: string;
  /** Fast only: a collection place worth adding. */
  addPlace?: AddOffer;
  /** Fast only: the next best places when they are close in value to `addPlace` (at most 2). */
  addMore?: AddOffer[];
  nowMs: number;
  ttlMs?: number;
}

export const PACE_QUESTION_TTL_MS = 60_000;

const DISMISS: Answer = { id: "dismiss", label: "answer.notNow", operator: { op: "dismiss" } };

/** Below this many spare minutes a fast walker with no place to add is not worth a question. */
export const MIN_LENGTHEN_SPARE_MIN = 12;
/** Behind by less than this: "more time" comes first, skipping a stop second. */
export const MILD_OVERRUN_MIN = 10;

/** Slow: min(1, projectedOverrun / 20). Fast: spare minutes / 30; with no place to add it offers a longer walk. */
export function paceCandidate(input: PaceProducerInput): Candidate | null {
  const { currentPaceMinPerKm: cur, plannedPaceMinPerKm: planned } = input;
  if (!(cur > 0) || !(planned > 0) || !(input.remainingPlannedMin > 0)) return null;
  const ratio = cur / planned;
  const expiresAtMs = input.nowMs + (input.ttlMs ?? PACE_QUESTION_TTL_MS);

  const spare = typeof input.spareMin === "number" && Number.isFinite(input.spareMin) ? input.spareMin : null;

  if (input.advice === "slow") {
    const overrunMin = spare !== null ? -spare : input.remainingPlannedMin * (ratio - 1);
    if (overrunMin <= 0) return null;
    // Never offer to drop the only stop left: an empty list makes the planner rediscover.
    const droppable =
      input.remainingStops.length > 1
        ? input.dropStopId
          ? input.remainingStops.find((s) => s.id === input.dropStopId && !s.pinned)
          : [...input.remainingStops].reverse().find((s) => !s.pinned)
        : undefined;
    const extendMin = Math.max(1, Math.round(overrunMin));
    const shorten: Answer = {
      id: "shorten",
      label: "answer.shorten",
      operator: { op: "shorten", dropStopIds: droppable ? [droppable.id] : undefined },
    };
    const keepAll: Answer = { id: "keep-all", label: "answer.keepAll", operator: { op: "keep-all-extend" } };
    // Mildly behind: giving the walk more time costs the walker nothing, so it leads.
    const answers: Answer[] =
      overrunMin < MILD_OVERRUN_MIN ? [keepAll, shorten, DISMISS] : [shorten, keepAll, DISMISS];
    return {
      kind: "pace-slow",
      urgency: 1,
      value: Math.min(1, overrunMin / 20),
      answers,
      expiresAtMs,
      context: { stop: droppable?.name ?? "", n: extendMin },
    };
  }

  const spareMin = spare !== null ? spare : input.remainingPlannedMin * (1 - ratio);
  if (spareMin <= 0) return null;
  const lengthen: Answer = { id: "lengthen", label: "answer.lengthen", operator: { op: "lengthen" } };
  const finishEarly: Answer = { id: "finish-early", label: "answer.finishEarly", operator: { op: "head-back" } };
  if (!input.addPlace) {
    if (spareMin < MIN_LENGTHEN_SPARE_MIN) return null;
    return {
      kind: "pace-fast",
      urgency: 1,
      value: Math.min(1, spareMin / 30),
      answers: [lengthen, finishEarly, DISMISS],
      expiresAtMs,
      context: { n: Math.round(spareMin) },
    };
  }
  const more = (input.addMore ?? []).slice(0, 2);
  const cost = (o: AddOffer) => Math.max(1, Math.round(o.costMin ?? o.detourMin));
  if (more.length === 0) {
    return {
      kind: "pace-fast",
      urgency: 1,
      value: Math.min(1, spareMin / 30),
      answers: [
        { id: "add", label: "answer.add", operator: { op: "add-place", placeId: input.addPlace.id } },
        lengthen,
        finishEarly,
      ],
      expiresAtMs,
      context: { place: input.addPlace.name, d: cost(input.addPlace) },
    };
  }
  // Close in value: the walker picks. Each answer names its place; the first is the best one.
  const offers = [input.addPlace, ...more];
  const context: Record<string, string | number> = {};
  offers.forEach((o, i) => {
    const n = i === 0 ? "" : String(i + 1);
    context[`place${n}`] = o.name;
    context[`kind${n}`] = o.category ?? "other";
    context[`n${n}`] = cost(o);
  });
  context.d = cost(input.addPlace);
  return {
    kind: "pace-fast",
    urgency: 1,
    value: Math.min(1, spareMin / 30),
    answers: [
      ...offers.map((o, i): Answer => ({
        id: i === 0 ? "add" : `add${i + 1}`,
        label: `answer.option${i + 1}`,
        operator: { op: "add-place", placeId: o.id },
      })),
      lengthen,
      finishEarly,
    ],
    expiresAtMs,
    context,
  };
}
