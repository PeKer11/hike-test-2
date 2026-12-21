/**
 * The walk's own markers, as HTML strings so Google and Leaflet draw the same thing: a cream disc with a dark ring and the
 * stop's number at night, a green disc with a white one by day (orange for the next stop, a check once passed, a flag where the walk ends), centred on its point, and a
 * small cream disc where it starts (never orange: that is the walker's own dot).
 */
import type { Coordinates, Waypoint } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";

/** Amber ring: the same "this one is pinned" the list's pin button uses. */
export const PIN_RING_COLOR = "rgba(245,158,11,0.9)";

/** The disc is 31px inside a 44px hit area; the anchor is the centre (round 58 P8, option A). */
const HIT = 44;
const DISC = 31;
const INK = "#123433";
const CREAM = "#F8F5EA";
/** Day values; r58.css sets the night ones on the root, so a marker follows the theme without being redrawn. */
const STOP_FILL = "var(--pin-fill, #0E7847)";
const STOP_INK = "var(--pin-ink, #FFFFFF)";
const STOP_RING = "var(--pin-ring, #FFFFFF)";
const NEXT_FILL = "#FF8A44";
const NEXT_INK = "#152A28";
export const pinSize = (_next: boolean) => ({ w: HIT, h: HIT });

const FLAG = '<svg viewBox="0 0 12 12" width="68%" height="68%" aria-hidden="true"><path fill="#123433" d="M1 1h1.4v10H1z"/><path fill="#F8F5EA" stroke="#123433" stroke-width=".7" d="M2.4 1.4h8.4v6H2.4z"/><path fill="#123433" d="M2.4 1.4h2.8v2H2.4zm5.6 0h2.8v2H8zM5.2 3.4H8v2H5.2zM2.4 5.4h2.8v2H2.4zm5.6 0h2.8v2H8z"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" width="62%" height="62%" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** A stop's disc. `finish`: the walk ends at this stop, or (with no label) at this point. `visited`: a check instead of the number. The anchor is the centre. */
export function pinHtml({ label = "", pinned = false, next = false, finish = false, visited = false }: { label?: string; pinned?: boolean; next?: boolean; finish?: boolean; visited?: boolean }): string {
  const glow = pinned ? `box-shadow:0 0 0 3px ${PIN_RING_COLOR},0 2px 5px rgba(18,52,51,0.3);` : "box-shadow:0 2px 5px rgba(18,52,51,0.3);";
  const fill = next ? NEXT_FILL : STOP_FILL;
  const ink = next ? NEXT_INK : STOP_INK;
  const inner = visited ? CHECK : finish && !label ? FLAG : label;
  const halo = next ? `<span data-halo style="position:absolute;left:50%;top:50%;width:${DISC}px;height:${DISC}px;margin:-${DISC / 2}px 0 0 -${DISC / 2}px;border-radius:9999px;box-shadow:0 0 0 7px rgba(255,138,68,0.32);"></span>` : "";
  const badge = finish && label ? `<span data-flag style="position:absolute;right:1px;top:1px;width:18px;height:18px;border-radius:9999px;background:${CREAM};border:1.5px solid ${INK};display:flex;align-items:center;justify-content:center;">${FLAG}</span>` : "";
  return `<span data-pin="${finish ? "finish" : next ? "next" : "stop"}"${visited ? " data-visited" : ""} style="position:relative;display:flex;align-items:center;justify-content:center;width:${HIT}px;height:${HIT}px;">${halo}<span style="position:relative;display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:${DISC}px;height:${DISC}px;border-radius:9999px;background:${fill};border:2.5px solid ${STOP_RING};color:${ink};font-weight:800;font-size:15px;line-height:1;${glow}">${inner}</span>${badge}</span>`;
}

export const START_SIZE = 18;
export function startHtml(): string {
  return `<span data-pin="start" style="display:block;width:${START_SIZE}px;height:${START_SIZE}px;border-radius:9999px;background:#F8F5EA;border:3px solid #123433;box-shadow:0 3px 5px rgba(27,38,32,0.35);box-sizing:border-box;"></span>`;
}

/** Ends this close make one place: a loop, or a walk that ends at a stop. */
const SAME_PLACE_M = 60;
const AT_STOP_M = 40;

/**
 * Where the line starts and ends. A loop has one flag, at its start. A walk that ends at a stop flags that stop's pin
 * (`finishStopId`) rather than stacking a second pin on it. The start disc is left out while the walker stands on it.
 */
export function endMarkers(geometry: Coordinates[] | undefined, waypoints: Waypoint[], walker?: Coordinates): { start?: Coordinates; finish?: Coordinates; finishStopId?: string } {
  if (!geometry || geometry.length < 2) return {};
  const first = geometry[0];
  const last = geometry[geometry.length - 1];
  if (haversineDistance(first, last) <= SAME_PLACE_M) return { finish: first };
  const start = walker && haversineDistance(walker, first) <= AT_STOP_M ? {} : { start: first };
  const end = waypoints.find((w) => haversineDistance(w.coordinates, last) <= AT_STOP_M);
  return end ? { ...start, finishStopId: end.id } : { ...start, finish: last };
}
