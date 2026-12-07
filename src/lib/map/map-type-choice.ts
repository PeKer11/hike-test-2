import type { BaseMap } from "./route-colors";

const KEY = "traike.mapType.v1";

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

/** A saved pick always wins; without one the walk opens on satellite and the planner on the plain map. */
export function shownMapType(saved: BaseMap | null, walking: boolean): BaseMap {
  return saved ?? (walking ? "satellite" : "map");
}
