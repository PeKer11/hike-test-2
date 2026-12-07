import type { Coordinates } from "@/lib/types";
import type { WalkPlan } from "@/lib/types/walk-plan";
import type { WalkCompanionInput } from "@/lib/types/walk-companion";
import type { PlanState } from "@/lib/walk/plan-state";

/**
 * A walk in progress, saved on the device so a reload (or a phone that killed the tab) does not end it.
 * Written when a real walk starts and as it moves on; cleared when the walker ends it.
 */
export interface ActiveWalkSnapshot {
  plan: WalkPlan;
  geometry: Coordinates[];
  input: WalkCompanionInput;
  visitedIds: string[];
  startedAt: number;
  lastFix: Coordinates | null;
  /** The saved walk this run belongs to, so a resumed walk can still record its run. */
  walkId?: string | null;
  /** The route rules the walk was built with, so mid-walk rebuilds keep them. */
  routeRules?: unknown;
  /** When the whole walk began (`startedAt` is the current leg's start after a change of route). */
  walkBeganAt?: number;
  /** Minutes and metres walked before the current leg, so the totals survive a reload. */
  legsBefore?: { minutes: number; meters: number };
  /** Minutes already spent against the current leg's budget before its first fix. */
  legOffsetMin?: number;
  /** The walk's constraints and first stops (loop, budget, exclusions, "the same places"). */
  planState?: PlanState | null;
  /** Every stop that has been on the walk, for the after-walk feedback. */
  walkStops?: WalkPlan["orderedAttractions"];
  savedAt: number;
}

export const ACTIVE_WALK_KEY = "traike.activeWalk.v1";
/** Older than this, a snapshot is a walk someone abandoned, not one to continue. */
export const ACTIVE_WALK_MAX_AGE_MS = 2 * 60 * 60_000;

export function saveActiveWalk(snapshot: Omit<ActiveWalkSnapshot, "savedAt">, now = Date.now()): void {
  try {
    localStorage.setItem(ACTIVE_WALK_KEY, JSON.stringify({ ...snapshot, savedAt: now }));
  } catch {
    // Storage blocked or full: the walk itself carries on, it just cannot be resumed.
  }
}

export function loadActiveWalk(now = Date.now()): ActiveWalkSnapshot | null {
  try {
    const raw = localStorage.getItem(ACTIVE_WALK_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<ActiveWalkSnapshot>;
    const usable =
      s &&
      typeof s.savedAt === "number" &&
      now - s.savedAt <= ACTIVE_WALK_MAX_AGE_MS &&
      s.plan &&
      Array.isArray(s.plan.orderedAttractions) &&
      Array.isArray(s.geometry) &&
      s.geometry.length >= 2 &&
      s.input &&
      Array.isArray(s.visitedIds);
    if (!usable) {
      clearActiveWalk();
      return null;
    }
    return s as ActiveWalkSnapshot;
  } catch {
    return null;
  }
}

export function clearActiveWalk(): void {
  try {
    localStorage.removeItem(ACTIVE_WALK_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** A walk that was closed mid-way (tab killed, phone off) and never ended by the walker: what to record about it. */
export interface AbandonedWalk {
  walkId: string;
  startedAt: string;
  minutes: number;
  /** The next stop not reached; absent when every stop was reached. */
  lastStopIndex?: number;
  finishedAt?: string;
}

/**
 * Returns the abandoned walk (too old to resume) once, and clears it, so it is recorded exactly one time the next time the app opens.
 * Null when there is none, when it was never saved as a walk, or when it ran under a minute. A snapshot young enough to resume is left alone.
 */
export function takeAbandonedWalk(now = Date.now()): AbandonedWalk | null {
  try {
    const raw = localStorage.getItem(ACTIVE_WALK_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<ActiveWalkSnapshot>;
    if (!s || typeof s.savedAt !== "number" || now - s.savedAt <= ACTIVE_WALK_MAX_AGE_MS) return null;
    clearActiveWalk();
    const stops = Array.isArray(s.plan?.orderedAttractions) ? s.plan.orderedAttractions : [];
    const seen = new Set(Array.isArray(s.visitedIds) ? s.visitedIds : []);
    const began = s.walkBeganAt ?? s.startedAt;
    if (typeof s.walkId !== "string" || !s.walkId || typeof began !== "number") return null;
    const minutes = Math.round((s.legsBefore?.minutes ?? 0) + Math.max(0, s.savedAt - (s.startedAt ?? s.savedAt)) / 60_000);
    if (minutes < 1) return null;
    const next = stops.findIndex((a) => !seen.has(a.id));
    return {
      walkId: s.walkId,
      startedAt: new Date(began).toISOString(),
      minutes: Math.min(minutes, 1440),
      ...(next >= 0 ? { lastStopIndex: next } : { finishedAt: new Date(s.savedAt).toISOString() }),
    };
  } catch {
    return null;
  }
}
