/**
 * The walk's own markers, as HTML strings so Google and Leaflet draw the same thing: the glossy 3D pin from the walk
 * deck for stops (the number sits in its cream ring), the same pin with a checkered flag where the walk ends, and a
 * small cream disc where it starts (never orange: that is the walker's own dot).
 */
import type { Coordinates, Waypoint } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";

/** Amber ring: the same "this one is pinned" the list's pin button uses. */
export const PIN_RING_COLOR = "rgba(245,158,11,0.9)";

const PIN_IMAGE = "/images/traike/3d/pin-map.png";
const SIZE = { stop: { w: 34, h: 46 }, next: { w: 42, h: 56 } } as const;
export const pinSize = (next: boolean) => (next ? SIZE.next : SIZE.stop);

const FLAG = '<svg viewBox="0 0 12 12" width="68%" height="68%" aria-hidden="true"><path fill="#1e3d2f" d="M1 1h1.4v10H1z"/><path fill="#fff7ec" stroke="#1e3d2f" stroke-width=".7" d="M2.4 1.4h8.4v6H2.4z"/><path fill="#1e3d2f" d="M2.4 1.4h2.8v2H2.4zm5.6 0h2.8v2H8zM5.2 3.4H8v2H5.2zM2.4 5.4h2.8v2H2.4zm5.6 0h2.8v2H8z"/></svg>';

/** A stop's pin. `finish`: the walk ends at this stop, or (with no label) at this point. The tip is the bottom centre. */
export function pinHtml({ label = "", pinned = false, next = false, finish = false }: { label?: string; pinned?: boolean; next?: boolean; finish?: boolean }): string {
  const { w, h } = pinSize(next);
  const ring = Math.round(w * 0.58);
  // The ring of the artwork is centred 37% down; the number (or the flag) covers it and its orange button.
  const face = `position:absolute;left:${(w - ring) / 2}px;top:${Math.round(h * 0.37 - ring / 2)}px;width:${ring}px;height:${ring}px;border-radius:9999px;display:flex;align-items:center;justify-content:center;`;
  const halo = next ? `<span data-halo style="${face}box-shadow:0 0 0 ${Math.round(w * 0.28)}px rgba(210,96,47,0.28);"></span>` : "";
  const glow = pinned ? `box-shadow:0 0 0 3px ${PIN_RING_COLOR};` : "";
  const inner = finish && !label ? FLAG : label;
  const badge = finish && label ? `<span data-flag style="position:absolute;right:-8px;top:-6px;width:20px;height:20px;border-radius:9999px;background:#d2602f;display:flex;align-items:center;justify-content:center;">${FLAG}</span>` : "";
  return `<span data-pin="${finish ? "finish" : next ? "next" : "stop"}" style="position:relative;display:block;width:${w}px;height:${h}px;filter:drop-shadow(0 4px 5px rgba(27,38,32,0.38));">${halo}<img src="${PIN_IMAGE}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;${finish && !label ? "filter:sepia(1) saturate(5) hue-rotate(-22deg) brightness(1.35);" : ""}"/><span style="${face}background:radial-gradient(circle at 35% 30%,#fffdf6,#efe2c8);color:#1e3d2f;font-weight:800;font-size:${next ? 15 : 13}px;${glow}">${inner}</span>${badge}</span>`;
}

export const START_SIZE = 18;
export function startHtml(): string {
  return `<span data-pin="start" style="display:block;width:${START_SIZE}px;height:${START_SIZE}px;border-radius:9999px;background:radial-gradient(circle at 35% 30%,#fffdf6,#e9d9bb);border:3px solid #1e3d2f;box-shadow:0 3px 5px rgba(27,38,32,0.35);box-sizing:border-box;"></span>`;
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
