import type { Attraction, AttractionCategory, Coordinates } from "@/lib/types";
import type { WalkCompanionInput } from "@/lib/types/walk-companion";
import { thinPath } from "@/lib/places/path";
import { AVOID_MAX_POINTS } from "@/lib/walk/clean-route";

export interface PlanRequestArgs {
  input: WalkCompanionInput;
  options?: {
    autoResume?: boolean;
    fixedOrder?: boolean;
    presetGeometry?: Coordinates[];
    /** The stroller / wheelchair mode `presetGeometry` was checked in. */
    presetAccess?: "stroller" | "wheelchair";
    fillRemainingTime?: boolean;
    heading?: number;
    /** The walker's words asked to discover: the planner may mix in a kind they do not pick, and fill up to eight stops. */
    explore?: boolean;
  };
  /** The stops to keep (already without the ones the walker has visited). */
  keep?: Attraction[];
  /** Stops the AI builder chose: they win over `keep`, in its order and with its route. */
  aiStops?: Attraction[];
  aiGeometry?: Coordinates[];
  aiDecided?: boolean;
  routeRules?: Record<string, unknown>;
  /** Do not walk a street twice. False overrides a planner rule the walker has since relaxed; unset leaves it. */
  noRepeat?: boolean;
  /** The line walked so far, so that the way home of a loop does not go back along it. */
  avoidTrack?: Coordinates[];
  activePinnedIds: string[];
  visitedIds: Iterable<string>;
  droppedIds: Iterable<string>;
  /** Kinds of place the walker said no to (mid-walk): discovery leaves them out. */
  excludeCategories?: AttractionCategory[];
  stopCount: number | null;
  notableOnly: boolean;
  learnPreferences: boolean;
  timeZone: string;
}

/**
 * The exact body of a POST /api/walk-plan. One function so that the build and the card's dry-run preview
 * ask the planner the same question and cannot drift apart.
 */
export function walkPlanRequestBody(a: PlanRequestArgs): Record<string, unknown> {
  const { input, options } = a;
  return {
    lat: input.origin.lat,
    lng: input.origin.lng,
    availableMinutes: input.availableMinutes,
    walkingPaceMinPerKm: input.walkingPaceMinPerKm,
    radiusMeters: input.radiusMeters,
    maxEndDistanceFromOriginMeters: input.maxEndDistanceFromOriginMeters,
    endAnchor: input.endAnchor,
    // A loop closes at the real start. Mid-walk `origin` is where the walker stands, so
    // without this a rebuild would end the walk at the spot it was rebuilt.
    returnTo: options?.autoResume ? input.endAnchor : undefined,
    preferredCategories: input.preferredCategories,
    explicitAttractions: a.aiStops ?? a.keep,
    fixedOrder: a.aiStops || options?.fixedOrder === true ? true : undefined,
    presetGeometry: a.aiGeometry ?? options?.presetGeometry,
    presetAccess: a.aiGeometry ? undefined : options?.presetAccess,
    ...a.routeRules,
    ...(a.noRepeat === undefined ? {} : { noRepeat: a.noRepeat }),
    avoidTrack: a.noRepeat && a.avoidTrack && a.avoidTrack.length >= 2 ? thinPath(a.avoidTrack, AVOID_MAX_POINTS) : undefined,
    pinnedAttractionIds: a.activePinnedIds,
    fillRemainingTime: options?.fillRemainingTime ?? false,
    heading: options?.heading,
    explore: options?.explore === true ? true : undefined,
    // Mid-walk, what discovery turns up must not be a place the walker has already been to or dropped.
    excludeIds: options?.autoResume ? [...new Set([...a.visitedIds, ...a.droppedIds])] : undefined,
    excludeCategories: a.excludeCategories?.length ? a.excludeCategories : undefined,
    stopCount: a.stopCount ?? undefined,
    notableOnly: a.notableOnly,
    learnPreferences: a.learnPreferences,
    timeZone: a.timeZone,
  };
}
