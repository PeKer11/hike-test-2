import { haversineDistance } from "@/lib/utils/geo";
import type { Attraction, Coordinates } from "@/lib/types";
import type { DirectionOption } from "./direction-options";
import { OPTIONS_ROUNDTRIP_FACTOR, OPTIONS_ROUNDTRIP_NEAR_ANCHOR_M } from "./discovery-cadence";
import { planHeadBackOption, routeDirectionOptions, type OfferedOption, type OptionsContext } from "./options-request";

/** A walk left with no stops is a short one: about this many minutes at most. */
export const NO_STOP_WALK_MAX_MIN = 20;

const isFinish = (a: Attraction) => a.tags?.destination === "1";

/**
 * The walk's stops once `removedId` is gone. `last`: no stop left to visit and no set finish, so the walk
 * becomes a short one with no stops (a walk that has a finish keeps going there).
 */
export function stopsAfterRemoval(stops: Attraction[], removedId: string, visitedIds: ReadonlySet<string> = new Set()) {
  const kept = stops.filter((s) => s.id !== removedId);
  const last = !kept.some((s) => isFinish(s) || !visitedIds.has(s.id));
  return { kept, last };
}

/**
 * A short walk with no stops, built the app's existing way (`/api/walk-options`): back to the set end,
 * else a round trip from the start of at most `NO_STOP_WALK_MAX_MIN` minutes. Null when it cannot be built
 * or would be longer than the walk it replaces.
 */
export async function routeNoStopWalk(
  walk: { origin: Coordinates; endAnchor?: Coordinates; walkingPaceMinPerKm: number },
  replacedMinutes: number,
  doFetch?: Parameters<typeof routeDirectionOptions>[2],
): Promise<OfferedOption | null> {
  const speedMpm = 1000 / walk.walkingPaceMinPerKm;
  const capMin = Math.min(NO_STOP_WALK_MAX_MIN, replacedMinutes);
  const ctx: OptionsContext = {
    origin: walk.origin,
    endAnchor: walk.endAnchor ?? null,
    walked: [],
    remainingMin: capMin,
    speedMpm,
    items: [],
    excludeIds: new Set(),
    abandonedPlan: [],
  };
  const away = walk.endAnchor && haversineDistance(walk.origin, walk.endAnchor) > OPTIONS_ROUNDTRIP_NEAR_ANCHOR_M;
  const built: DirectionOption[] = away
    ? planHeadBackOption(ctx)
    : [{ theme: "nature", mode: "roundtrip", stops: [], sector: null, score: 0, estMinutes: capMin * OPTIONS_ROUNDTRIP_FACTOR, seed: 0, roundTripLengthM: capMin * speedMpm * OPTIONS_ROUNDTRIP_FACTOR }];
  const pick = (await routeDirectionOptions(ctx, built, doFetch))[0];
  return pick && pick.minutes <= replacedMinutes ? pick : null;
}
