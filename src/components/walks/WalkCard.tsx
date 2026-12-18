"use client";

import { MiniRoute } from "@/components/walks/MiniRoute";
import { R58Icon } from "@/components/ui/r58-icons";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import type { Units } from "@/lib/utils/units";
import { routeOf } from "@/lib/walks/walk-again";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import { displayWalkTitle } from "@/lib/walks/walk-history";

const COPY = {
  en: { min: "min", km: "km", route: "Route of" },
  he: { min: "דק׳", km: 'ק"מ', route: "מסלול" },
} as const;

const RING_LEN = 2 * Math.PI * 25;

/**
 * A walk as the Home card (round 36): the route drawn on a white tile, the name (up to two lines), distance and minutes, and Home's
 * progress ring with play. The ring is the main action (its label says what it does); the rest of the card opens the walk.
 * `progress` is stops reached / stops, 0..1, for a walk in progress.
 */
export function WalkCard({
  walk,
  lang,
  units,
  actionLabel,
  onAction,
  walked,
  progress = 0,
  onOpen,
  openLabel,
}: {
  walk: SavedWalk;
  lang: "he" | "en";
  units: Units;
  actionLabel: string;
  onAction: () => void;
  /** Added after the numbers: when it was last walked (a short date), or the draft word. */
  walked?: string | null;
  progress?: number;
  onOpen?: () => void;
  openLabel?: string;
}) {
  const t = COPY[lang];
  const title = displayWalkTitle(walk, lang);
  const parts: string[] = [];
  if (walk.distanceM !== null) parts.push(`${convertKm(walk.distanceM / 1000, units).toFixed(1)} ${units === "miles" ? distanceUnitLabel(lang, units) : t.km}`);
  if (walk.totalMin !== null) parts.push(`${Math.round(walk.totalMin)} ${t.min}`);
  const pct = Math.max(0, Math.min(1, progress));
  const first = walk.stops[0]?.name;
  const body = (
    <>
      <span className="r58-minibtn r58-mapmini" aria-hidden>
        <MiniRoute geometry={routeOf(walk)} />
      </span>
      <span className="r58-grow">
        <b className="r58-wtitle"><bdi>{title}</bdi></b>
        {first ? <span className="r58-wstop"><R58Icon name="pin" size="sm" /><bdi>{first}</bdi></span> : null}
        {parts.length > 0 ? <span className="r58-meta">{parts.map((p, i) => <span key={i}><bdi className="whitespace-nowrap">{p}</bdi></span>)}</span> : null}
        {walked ? <span className="r58-wdate"><bdi>{walked}</bdi></span> : null}
      </span>
    </>
  );
  return (
    <li className="r58-wcard w36">
      {onOpen ? (
        <button type="button" aria-label={openLabel ?? title} onClick={onOpen} className="r58-whit w36-open">{body}</button>
      ) : (
        <div className="r58-whit w36-open">{body}</div>
      )}
      <button type="button" className="r58-again r58-wagain" aria-label={actionLabel} title={actionLabel} onClick={onAction}>
        {pct > 0 ? (
          <svg className="r58-arc" viewBox="0 0 58 58" width="44" height="44" aria-hidden>
            <circle cx="29" cy="29" r="26" strokeDasharray={`${(pct * 2 * Math.PI * 26).toFixed(1)} 400`} />
          </svg>
        ) : null}
        <R58Icon name="walk" />
      </button>
    </li>
  );
}
