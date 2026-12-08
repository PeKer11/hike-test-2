import { useSyncExternalStore } from "react";

export type Units = "km" | "miles";

export const UNITS_KEY = "traike.units";

const listeners = new Set<() => void>();
let blocked: Units | null = null;

/** The walker's distance unit, read from this device. Anything unreadable is km. */
export function getUnits(): Units {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(UNITS_KEY) === "miles" ? "miles" : "km";
  } catch {
    return blocked ?? "km";
  }
}

export function setUnits(units: Units): void {
  try {
    localStorage.setItem(UNITS_KEY, units);
  } catch {
    // Storage is blocked: the choice lasts until the next load only.
    blocked = units;
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The chosen unit; every screen using it updates when it changes. The server renders km. */
export function useUnits(): Units {
  return useSyncExternalStore(subscribe, getUnits, () => "km");
}
