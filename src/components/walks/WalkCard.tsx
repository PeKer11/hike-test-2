"use client";

import { Fragment } from "react";
import { RouteSketch } from "@/components/walks/RouteSketch";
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
  if (walked) parts.push(walked);
  const pct = Math.max(0, Math.min(1, progress));
  const body = (
    <>
      <span className="sk">
        <RouteSketch route={routeOf(walk)} label={`${t.route} ${title}`} square className="h-[46px] w-[46px] !rounded-none !bg-transparent" />
      </span>
      <span className="t">
        <b><bdi>{title}</bdi></b>
        {parts.length > 0 ? <span>{parts.map((p, i) => <Fragment key={i}>{i > 0 ? ", " : null}<bdi className="whitespace-nowrap">{p}</bdi></Fragment>)}</span> : null}
      </span>
    </>
  );
  return (
    <li className="w36">
      {onOpen ? (
        <button type="button" aria-label={openLabel ?? title} onClick={onOpen} className="w36-open">{body}</button>
      ) : (
        <div className="w36-open">{body}</div>
      )}
      <button type="button" className="r35-ring w36-ring" aria-label={actionLabel} title={actionLabel} onClick={onAction}>
        <svg viewBox="0 0 58 58" width="58" height="58" aria-hidden>
          <circle className="tr" cx="29" cy="29" r="25" />
          {pct > 0 ? <circle className="pr" cx="29" cy="29" r="25" strokeDasharray={`${(pct * RING_LEN).toFixed(1)} 400`} /> : null}
        </svg>
        <svg className="tri" width="18" height="20" viewBox="0 0 18 20" aria-hidden><path d="M2 2.2v15.6c0 .9 1 1.5 1.8 1L16.3 11c.7-.5.7-1.5 0-2L3.8 1.2C3 .7 2 1.3 2 2.2z" /></svg>
      </button>
    </li>
  );
}
