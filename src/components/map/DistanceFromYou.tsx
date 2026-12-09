"use client";

import { distanceFromYouLine } from "@/lib/geo/distance-from-you";
import { getUserLang, getUserPosition, useUserLang, useUserPosition } from "@/lib/geo/user-position";
import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import { getUnits } from "@/lib/utils/units";
import { useUnits } from "@/lib/utils/use-units";

/** The popup line "1.2 km from you": only when the planner has a position, never a guess. Same text style as the popup. */
export function DistanceFromYou({ at }: { at: Coordinates }) {
  const here = useUserPosition();
  const lang = useUserLang();
  const units = useUnits();
  if (!here) return null;
  const line = distanceFromYouLine(haversineDistance(here, at), units, lang);
  if (!line) return null;
  return (
    <div data-testid="distance-from-you" className="text-sm font-bold">
      {line}
    </div>
  );
}

/** The same line as plain text, for popups that are built as HTML strings (null without a position). */
export function distanceFromYouText(at: Coordinates): string | null {
  const here = getUserPosition();
  if (!here) return null;
  return distanceFromYouLine(haversineDistance(here, at), getUnits(), getUserLang());
}
