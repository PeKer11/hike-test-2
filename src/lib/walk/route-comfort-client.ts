import type { Coordinates, WalkPlan } from "@/lib/types";
import { ASSISTANT_DEFAULTS_STORAGE_KEY } from "@/lib/assistant/defaults";
import { haversineDistance } from "@/lib/utils/geo";
import { analyzeRoute } from "./route-quality";
import { comfortPlan, DEFAULT_STREET_LEVEL, decideComfort, isStreetLevel, type StreetLevel } from "./route-comfort";
import type { ComfortResult } from "./route-comfort-run";
import { isNight } from "./sun";

/** The server gives each of its two lookups 6 s; the browser gives up a little after both. */
export const COMFORT_CLIENT_TIMEOUT_MS = 14_000;

export interface StreetPrefs {
  level: StreetLevel;
  nightLit: boolean;
}

/** "The way itself" setting, from the same browser storage as the chat's other standing answers. */
export function readStreetPrefs(storage?: Pick<Storage, "getItem">): StreetPrefs {
  const prefs: StreetPrefs = { level: DEFAULT_STREET_LEVEL, nightLit: true };
  try {
    const raw = (storage ?? window.localStorage).getItem(ASSISTANT_DEFAULTS_STORAGE_KEY);
    if (!raw) return prefs;
    const saved = JSON.parse(raw) as { streetLevel?: unknown; nightLit?: unknown };
    if (isStreetLevel(saved.streetLevel)) prefs.level = saved.streetLevel;
    if (typeof saved.nightLit === "boolean") prefs.nightLit = saved.nightLit;
  } catch {
    // Blocked or broken storage: the defaults.
  }
  return prefs;
}

/** Start, every stop in order, finish: what the original line runs through. */
export function comfortWaypoints(plan: WalkPlan, geometry: Coordinates[]): Coordinates[] {
  const points = [geometry[0], ...plan.orderedAttractions.map((a) => a.coordinates), geometry[geometry.length - 1]];
  return points.filter((p, i) => i === 0 || haversineDistance(points[i - 1], p) > 15);
}

/**
 * Whether a build may be looked at for back-alleys at all: only a walk the walker asked for, before it starts, whose line
 * the planner drew itself or the chat just checked itself (`presetGeometry` with `aiDecided`, no saved walk: only the chat's
 * fresh build sends both; a card's line is mid-walk). Not a mid-walk rebuild, a replayed saved walk, a line the walker
 * picked, or a walk with route rules a re-route could break (a no-repeat or loop walk is checked: the new line may not repeat more).
 */
export function comfortApplies(b: {
  midWalk: boolean;
  autoResume: boolean;
  existingWalkId?: string;
  presetGeometry?: unknown;
  /** The chat decided the stops (see the call site: with a preset line and no saved walk it is the chat's own fresh walk). */
  aiDecided?: boolean;
  rules?: { noRepeat?: boolean; avoidStreets?: string[]; avoidDangerous?: boolean; stayInArea?: string; access?: string } | null;
  plan: WalkPlan;
}): boolean {
  const r = b.rules;
  return (
    !b.midWalk &&
    !b.autoResume &&
    !b.existingWalkId &&
    (!b.presetGeometry || b.aiDecided === true) &&
    b.plan.orderedAttractions.length > 0 &&
    (b.plan.geometry?.length ?? 0) >= 2 &&
    !(r && (r.avoidStreets?.length || r.avoidDangerous || r.stayInArea || r.access))
  );
}

/** The repeat and loop measure of the no-repeat rule, on a line. */
function shapeOf(line: Coordinates[]): { repeatedKm: number; closesLoop: boolean } {
  const q = analyzeRoute(line);
  return { repeatedKm: q.repeatedKm, closesLoop: q.closesLoop };
}

export interface ComfortOutcome {
  /** Dev-only debugging: the share of the route on back-ways. */
  share: number;
  backWayM: number;
  /** Present when the comfortable route is better and within the walker's limits. */
  swap?: { plan: WalkPlan; geometry: Coordinates[]; alleys: number; extraMin: number };
}

/**
 * One background check of a freshly built walk. Resolves null on ANY failure (server, Overpass, router, timeout),
 * and the caller then leaves the original untouched.
 */
export async function checkComfort(a: {
  plan: WalkPlan;
  geometry: Coordinates[];
  prefs: StreetPrefs;
  availableMinutes: number;
  paceMinPerKm: number;
  nowMs: number;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  /** The walker asked to avoid alleys at dusk: judge the line as at night, whatever the clock and the saved setting say. */
  forceNight?: boolean;
}): Promise<ComfortOutcome | null> {
  const { plan, geometry, prefs } = a;
  if (geometry.length < 2 || plan.orderedAttractions.length === 0) return null;
  const night = a.forceNight === true || (prefs.nightLit && isNight(a.nowMs, geometry[0].lat, geometry[0].lng));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), a.timeoutMs ?? COMFORT_CLIENT_TIMEOUT_MS);
  try {
    const res = await (a.fetchFn ?? fetch)("/api/route-comfort", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ waypoints: comfortWaypoints(plan, geometry), geometry, level: prefs.level, night }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ComfortResult;
    if (typeof data.routeM !== "number" || typeof data.backWayM !== "number") return null;
    const outcome: ComfortOutcome = { share: data.share, backWayM: data.backWayM };
    const cand = data.candidate;
    if (cand && cand.geometry.length >= 2) {
      const decision = decideComfort({
        level: prefs.level,
        original: { distanceM: data.routeM, backWayM: data.backWayM, runs: data.runs, strictM: data.strictM, ...shapeOf(geometry) },
        candidate: { distanceM: cand.distanceM, backWayM: cand.backWayM, runs: cand.runs, strictM: cand.strictM, ...shapeOf(cand.geometry) },
        paceMinPerKm: a.paceMinPerKm,
        planTotalMinutes: plan.totalMinutes,
        availableMinutes: a.availableMinutes,
      });
      if (decision.accept) {
        outcome.swap = {
          plan: comfortPlan(plan, cand.geometry, decision.extraM, decision.extraMin),
          geometry: cand.geometry,
          alleys: Math.max(1, data.runs - cand.runs),
          extraMin: decision.extraMin,
        };
      }
    }
    return outcome;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
