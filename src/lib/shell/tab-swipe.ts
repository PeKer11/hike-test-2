import { NAV_ITEMS, navFor } from "@/components/shell/nav";
import type { AppView } from "@/lib/shell/planner-bridge";

export type SwipeDirection = "next" | "prev" | "none";

const MIN_DX = 64;
const DOMINANCE = 1.6;
const MAX_MS = 700;

/** The screen follows the finger: in English the next tab sits to the right, so a swipe left brings it; in Hebrew the bar runs
 * right to left, so a swipe right brings the next tab. */
export function decideSwipe(g: { dx: number; dy: number; ms: number; touches: number }, rtl = false): SwipeDirection {
  if (g.touches !== 1 || g.ms >= MAX_MS) return "none";
  const adx = Math.abs(g.dx);
  if (adx < MIN_DX || adx <= DOMINANCE * Math.abs(g.dy)) return "none";
  return g.dx < 0 !== rtl ? "next" : "prev";
}

/** The tab a swipe leads to, in bar order, no wrap-around; Walk is skipped when no walk is live. */
export function swipeDestination(view: AppView, dir: SwipeDirection, walkLive: boolean): AppView | null {
  if (dir === "none") return null;
  const ids = NAV_ITEMS.map((i) => i.id).filter((id) => id !== "walk" || walkLive);
  const at = ids.indexOf(navFor(view));
  if (at < 0) return null;
  return ids[at + (dir === "next" ? 1 : -1)] ?? null;
}

const BLOCKED =
  ".tk-plan-map, .leaflet-container, .gm-style, input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=dialog], [role=slider], [data-no-tab-swipe]";

/** False when the touch began on the map, a form control, a dialog or a sideways scroller. */
export function swipeStartAllowed(target: Element | null): boolean {
  if (!target) return false;
  if (target.closest(BLOCKED)) return false;
  for (let n: Element | null = target; n; n = n.parentElement) {
    const ox = getComputedStyle(n).overflowX;
    if ((ox === "auto" || ox === "scroll") && n.scrollWidth > n.clientWidth + 1) return false;
  }
  return true;
}
