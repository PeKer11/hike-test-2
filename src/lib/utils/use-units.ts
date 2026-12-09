import { useSyncExternalStore } from "react";

import { getUnits, subscribeUnits, type Units } from "@/lib/utils/units";

/** The chosen unit; every screen using it updates when it changes. The server renders km. Kept apart from units.ts so server code can read the unit without React. */
export function useUnits(): Units {
  return useSyncExternalStore(subscribeUnits, getUnits, () => "km");
}
