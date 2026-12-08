import type { AttractionCategory } from "@/lib/types";

export interface ShortenCandidate {
  id: string;
  category: AttractionCategory;
  pinned?: boolean;
  /** A park, viewpoint, trail ...: not worth reaching in the dark. */
  dayOnly?: boolean;
  /** Minutes from now until the walker reaches it. */
  arriveMin?: number | null;
  /** Walking saved by dropping it (higher = a costlier detour). */
  savedM: number;
}

export interface ShortenTaste {
  nowMs?: number;
  sunsetMs?: number | null;
  /** The walker's liked kinds, best first. */
  preferred?: readonly AttractionCategory[];
  disliked?: readonly AttractionCategory[];
  /** Explicit shorten with every stop pinned: still takes one (the walker asked). Companion questions leave this off. */
  allowPinnedFallback?: boolean;
}

const costliest = (list: ShortenCandidate[]): ShortenCandidate | null => {
  let best: ShortenCandidate | null = null;
  for (const s of list) if (best === null || s.savedM > best.savedM) best = s;
  return best;
};

/**
 * Which remaining stop to give up when the walker is short on time, in this order: (a) a day-only stop reached after
 * sunset, (b) a second stop of a kind already on the walk (the later one), (c) a stop of a kind the walker does not
 * like, (d) the costliest detour. Pinned stops are not touched, and the stop of the walker's top liked kind stays
 * while any other stop can go. Null when nothing may be dropped.
 */
export function chooseShortenStop(stops: readonly ShortenCandidate[], taste: ShortenTaste = {}): string | null {
  if (stops.length === 0) return null;
  const unpinned = stops.filter((s) => !s.pinned);
  let pool = unpinned.length > 0 ? unpinned : taste.allowPinnedFallback ? [...stops] : [];
  if (pool.length === 0) return null;
  const top = taste.preferred?.[0];
  if (top && pool.length > 1) {
    const rest = pool.filter((s) => s.category !== top);
    if (rest.length > 0) pool = rest;
  }
  const inPool = new Set(pool.map((s) => s.id));

  if (typeof taste.nowMs === "number" && typeof taste.sunsetMs === "number") {
    const { nowMs, sunsetMs } = taste;
    const dark = pool.filter((s) => s.dayOnly === true && typeof s.arriveMin === "number" && nowMs + s.arriveMin * 60_000 >= sunsetMs);
    const pick = costliest(dark);
    if (pick) return pick.id;
  }

  const seen = new Set<string>();
  let repeat: ShortenCandidate | null = null;
  for (const s of stops) {
    if (seen.has(s.category) && inPool.has(s.id)) repeat = s;
    seen.add(s.category);
  }
  if (repeat) return repeat.id;

  const liked = taste.preferred ?? [];
  const disliked = taste.disliked ?? [];
  const unliked = pool.filter((s) => disliked.includes(s.category) || (liked.length > 0 && !liked.includes(s.category)));
  const pick = costliest(unliked.length > 0 ? unliked : pool);
  return pick ? pick.id : null;
}
