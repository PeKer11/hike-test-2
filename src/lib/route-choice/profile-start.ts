import type { TasteLevel } from "@/lib/assistant/defaults";
import type { FocusType } from "@/lib/assistant/focus";

import { FEATURE_NAMES } from "./ranker-features";

/** What the walker set up front: the chat's standing tastes and street setting, and the profile's attraction types. */
export interface ProfileSettings {
  tastes?: Record<string, TasteLevel>;
  streetLevel?: "shortest" | "balanced" | "main";
  attractionFocus?: FocusType[];
}

/** How far one stated setting moves a weight (§16.2: "for example, park +0.5"). */
const STEP = 0.5;
const FOCUS: Record<FocusType, Array<[string, number]>> = {
  must_see: [["interest", STEP]],
  hidden_gems: [["interest", -STEP]],
  food_markets: [["share_food", STEP], ["share_shopping", STEP / 2]],
  viewpoints: [["share_viewpoint", STEP]],
  nature_parks: [["share_park", STEP], ["share_nature", STEP]],
};
const STREET: Record<string, Array<[string, number]>> = { main: [["backWayShare", -1]], shortest: [["backWayShare", STEP]] };

/**
 * The walker's starting offset on the global weights, from their settings (§16.2 table, first row). Computed per build
 * and never stored. Only taste weights move: defects and broken rules stay fixed.
 */
export function profileStart(p: ProfileSettings): number[] {
  const out = new Array<number>(FEATURE_NAMES.length).fill(0);
  const add = ([name, v]: [string, number]) => {
    const i = FEATURE_NAMES.indexOf(name);
    if (i >= 0) out[i] += v;
  };
  for (const [kind, level] of Object.entries(p.tastes ?? {})) add([`share_${kind}`, level === "more" ? STEP : -STEP]);
  for (const f of p.attractionFocus ?? []) FOCUS[f]?.forEach(add);
  STREET[p.streetLevel ?? ""]?.forEach(add);
  return out;
}
