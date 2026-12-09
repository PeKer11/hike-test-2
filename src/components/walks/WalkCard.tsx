"use client";

import type { ReactNode } from "react";

import { BTN_ALT_SM } from "@/components/ui/panel-style";
import { RouteSketch } from "@/components/walks/RouteSketch";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import type { Units } from "@/lib/utils/units";
import { routeOf } from "@/lib/walks/walk-again";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import { displayWalkTitle } from "@/lib/walks/walk-history";

const COPY = {
  en: { min: "min", km: "km", stops: "stops", route: "Route of" },
  he: { min: "דק׳", km: 'ק"מ', stops: "תחנות", route: "מסלול" },
} as const;

/**
 * A walk as a ticket (Home and Walks): a cream top with its route drawn small, the title and one secondary button; a dashed
 * perforation; an apricot stub with the numbers (minutes, distance in the walker's units, stops, or when it was walked).
 * `onOpen` makes the title one button.
 */
export function WalkCard({
  walk,
  lang,
  units,
  actionLabel,
  onAction,
  walked,
  onOpen,
  openLabel,
}: {
  walk: SavedWalk;
  lang: "he" | "en";
  units: Units;
  actionLabel: string;
  onAction: () => void;
  /** When it was last walked (a short date); replaces the stops count in the stub. */
  walked?: string | null;
  onOpen?: () => void;
  openLabel?: string;
}) {
  const t = COPY[lang];
  const title = displayWalkTitle(walk, lang);
  const cells: { v: string; l: string }[] = [];
  if (walk.totalMin !== null) cells.push({ v: String(Math.round(walk.totalMin)), l: t.min });
  if (walk.distanceM !== null) cells.push({ v: convertKm(walk.distanceM / 1000, units).toFixed(1), l: units === "miles" ? distanceUnitLabel(lang, units) : t.km });
  if (walked) cells.push({ v: walked, l: "" });
  else if (walk.stops.length > 0) cells.push({ v: String(walk.stops.length), l: t.stops });
  const heading: ReactNode = <bdi>{title}</bdi>;
  return (
    <li className="tk-wcard">
      <div className="tk-wcard-top">
        <span className="tk-wcard-acc">
          <RouteSketch route={routeOf(walk)} label={`${t.route} ${title}`} square className="h-full w-full !rounded-full !border-0 !bg-transparent" />
        </span>
        {onOpen ? (
          <button type="button" aria-label={openLabel ?? title} onClick={onOpen} className="tk-wcard-title">{heading}</button>
        ) : (
          <span className="tk-wcard-title">{heading}</span>
        )}
        <button type="button" className={`${BTN_ALT_SM} shrink-0`} onClick={onAction}>
          {actionLabel}
        </button>
      </div>
      {cells.length > 0 ? (
        <div className="tk-wcard-stub">
          {cells.map((c, i) => (
            <div key={`${i}-${c.l}`}>
              <b><bdi>{c.v}</bdi></b>
              {c.l ? <span>{c.l}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
    </li>
  );
}
