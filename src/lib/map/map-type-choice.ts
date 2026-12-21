import type { BaseMap } from "./route-colors";

// v2 (2026-12-21): picks saved while the planner still opened on the plain map are dropped once, so satellite shows by default.
const KEY = "traike.mapType.v2";

/** The walker's own pick, or null when they never made one (or storage is blocked). */
export function loadMapType(): BaseMap | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "map" || v === "satellite" ? v : null;
  } catch {
    return null;
  }
}

export function saveMapType(type: BaseMap): void {
  try {
    localStorage.setItem(KEY, type);
  } catch {
    // Storage blocked: the choice just won't persist.
  }
}

/** A saved pick always wins; without one both the planner and the walk open on satellite (the owner's choice, 2026-12-21). */
export function shownMapType(saved: BaseMap | null): BaseMap {
  return saved ?? "satellite";
}
