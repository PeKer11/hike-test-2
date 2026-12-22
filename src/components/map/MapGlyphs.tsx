"use client";

import { ExpandIcon, FitRouteIcon, LayersIcon, NavArrowIcon } from "@/components/ui/icons";
import { R58Icon } from "@/components/ui/r58-icons";

/**
 * The controls drawn on the live-walk map: follow me, the whole route, the full map, and layers
 * (opens the Details sheet at its display section). Everything else lives in Details.
 */
const BASE = "pointer-events-auto tk-champagne tk-mapbtn";

const LABELS = {
  en: { follow: "Re-centre on me", route: "Show whole route", layers: "Map layers", full: "Full map", exitFull: "Leave full map" },
  he: { follow: "מרכזו אותי במפה", route: "הצגת כל המסלול", layers: "שכבות מפה", full: "מפה מלאה", exitFull: "יציאה ממפה מלאה" },
} as const;

export function MapGlyphs({
  showFollow,
  following,
  onFollow,
  onFitRoute,
  fitting = false,
  onLayers,
  mapFull = false,
  onMapFull,
  lang = "en",
}: {
  showFollow: boolean;
  /** True while the map is following the walker; false after they dragged it away. */
  following: boolean;
  onFollow: () => void;
  /** Frame the whole route (what is left, what is walked, and where the walker is); absent = no such control. */
  onFitRoute?: () => void;
  /** The whole-route view is up (it holds the map off the walker until it is tapped again). */
  fitting?: boolean;
  onLayers?: () => void;
  /** Map mode: the screen is the map. Absent = no such control. */
  mapFull?: boolean;
  onMapFull?: (on: boolean) => void;
  lang?: "he" | "en";
}) {
  const t = LABELS[lang];
  const follow = showFollow ? (
    <button
      type="button"
      onClick={onFollow}
      aria-label={t.follow}
      aria-pressed={following}
      className={BASE}
    >
      {/* The navigation arrow: "me". Filled while the map follows the walker. */}
      <NavArrowIcon filled={following} />
    </button>
  ) : null;
  const fit = onFitRoute ? (
    <button
      type="button"
      onClick={onFitRoute}
      aria-label={t.route}
      aria-pressed={fitting}
      className={BASE}
    >
      {/* The route from end to end: "see all of it". */}
      <FitRouteIcon />
    </button>
  ) : null;
  // Round 59: on the full map the way out is a close (X) at the top of the column, then the whole route, then "me".
  const exit = onMapFull ? (
    <button
      type="button"
      onClick={() => onMapFull(!mapFull)}
      aria-label={mapFull ? t.exitFull : t.full}
      aria-pressed={mapFull}
      className={`${BASE} r59-exit`}
    >
      {mapFull ? <R58Icon name="close" /> : <ExpandIcon className="h-6 w-6" />}
    </button>
  ) : null;
  return (
    // On the right in both languages: Google's logo is bottom-left, and on a short map the column would cover it.
    <div className="pointer-events-none absolute right-3 top-3 z-[1000] flex flex-col gap-2">
      {mapFull && onMapFull ? exit : null}
      {mapFull ? fit : follow}
      {mapFull ? follow : fit}
      {!mapFull && onMapFull ? exit : null}
      {onLayers ? (
        <button type="button" onClick={onLayers} aria-label={t.layers} className={BASE}>
          <LayersIcon />
        </button>
      ) : null}
    </div>
  );
}
