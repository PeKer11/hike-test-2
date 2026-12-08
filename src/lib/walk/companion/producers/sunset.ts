import type { Coordinates } from "@/lib/types";

import type { Candidate } from "../companion-types";
import { darkDrops } from "../../night-fit";
import { sunsetMs } from "../sun";
import type { PaceStop } from "./pace";

export interface SunsetProducerInput {
  nowMs: number;
  position: Coordinates;
  remainingWalkMin: number;
  /** Stop to drop when the walker accepts shortening, if one is droppable. */
  dropStopId?: string;
  /** Stops still ahead. A lone stop is never offered for dropping. */
  remainingStopCount?: number;
  /**
   * The stops still ahead, with what the app knows of them. Day-only stops (park, viewpoint ...) the walker would
   * reach after sunset are the ones offered for dropping, in place of `dropStopId`.
   */
  remainingStops?: PaceStop[];
  ttlMs?: number;
}

export const SUNSET_QUESTION_TTL_MS = 90_000;

/** value = clamp((remaining - minutesToSunset + 10) / 30). Null once the sun is down. */
export function sunsetCandidate(input: SunsetProducerInput): Candidate | null {
  const sunset = sunsetMs(input.nowMs, input.position.lat, input.position.lng);
  if (sunset === null) return null;
  const minutesToSunset = (sunset - input.nowMs) / 60_000;
  if (minutesToSunset <= 0) return null;
  const value = Math.max(
    0,
    Math.min(1, (input.remainingWalkMin - minutesToSunset + 10) / 30),
  );
  if (value <= 0) return null;
  // Safety: the walk would end after dark.
  const droppable =
    input.dropStopId !== undefined &&
    (input.remainingStopCount === undefined || input.remainingStopCount > 1);
  const capMin = Math.max(1, Math.floor(minutesToSunset));
  const dark = input.remainingStops ? darkDrops(input.remainingStops, input.nowMs, sunset) : [];
  const darkNames = dark.map((id) => input.remainingStops?.find((s) => s.id === id)?.name ?? "");
  // "Park +2": the first one by name, the rest as a count.
  const darkLabel = darkNames.length > 1 ? `${darkNames[0]} +${darkNames.length - 1}` : (darkNames[0] ?? "");
  const endsAfterDark = input.remainingWalkMin > minutesToSunset;
  return {
    kind: "sunset",
    urgency: endsAfterDark ? 3 : 2,
    value,
    answers: [
      {
        id: "shorten",
        label: "answer.shorten",
        operator:
          dark.length > 0
            ? // Giving up the daylight stops is the whole offer: no cap, so the evening stops (food) stay.
              { op: "shorten", dropStopIds: dark }
            : {
                op: "shorten",
                dropStopIds: droppable ? [input.dropStopId!] : undefined,
                // Always cap: dropping a stop must not lose the end-by-sunset limit.
                capMin,
              },
      },
      // Not with every stop behind the walker: an empty list makes the planner look for new ones.
      ...(input.remainingStops?.length === 0 ? [] : [{ id: "lit", label: "answer.lit", operator: { op: "lit-streets" as const, dropStopIds: dark } }]),
      { id: "continue", label: "answer.continue", operator: { op: "dismiss" } },
    ],
    expiresAtMs: input.nowMs + (input.ttlMs ?? SUNSET_QUESTION_TTL_MS),
    context: {
      m: Math.round(minutesToSunset),
      r: Math.round(input.remainingWalkMin),
      ...(dark.length > 0 ? { stop: darkLabel } : {}),
    },
  };
}
