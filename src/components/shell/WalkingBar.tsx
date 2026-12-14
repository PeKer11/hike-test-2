"use client";

import { useEffect, useState } from "react";

import { plainTitle, RouteThumb } from "@/components/shell/HomeView";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";
import { loadActiveWalk, type ActiveWalkSnapshot } from "@/lib/walk/active-walk-store";
import { stopsFromAttractions, titleForWalk } from "@/lib/walks/walk-history";

const COPY = {
  en: { back: "Back to the walk", min: "min", km: "km", stops: (d: number, n: number) => `${d} of ${n} stops` },
  he: { back: "חזרה להליכה", min: "דק׳", km: 'ק"מ', stops: (d: number, n: number) => `${d} מתוך ${n} תחנות` },
} as const;

/** While a walk is live, a slim glass bar above the tab bar on the other tabs: the route, the walk's name, one live line, and a round button back to it. */
export function WalkingBar({ lang, onBack }: { lang: "he" | "en"; onBack: () => void }) {
  const t = COPY[lang];
  const units = useUnits();
  const [snap, setSnap] = useState<ActiveWalkSnapshot | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setSnap(loadActiveWalk());
    const id = window.setInterval(() => {
      setNow(Date.now());
      setSnap(loadActiveWalk());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const name = snap ? titleForWalk(stopsFromAttractions(snap.plan.orderedAttractions), new Date(snap.walkBeganAt ?? snap.startedAt), lang) : t.back;
  let line: string | null = null;
  if (snap) {
    const done = snap.visitedIds.length;
    const minLeft = Math.max(0, Math.round(snap.plan.totalMinutes - ((now - snap.startedAt) / 60000 + (snap.legOffsetMin ?? 0))));
    const km = snap.plan.segments.slice(done).reduce((n, s) => n + s.distanceMeters, 0) / 1000;
    line = `${minLeft} ${t.min}, ${convertKm(km, units).toFixed(1)} ${units === "miles" ? distanceUnitLabel(lang, units) : t.km}`;
  }
  return (
    <button type="button" onClick={onBack} className="r34-mini" data-testid="walking-bar" aria-label={`${name}, ${t.back}`}>
      <RouteThumb geometry={snap?.geometry} />
      <span className="r34-mini-t">
        <b><bdi>{plainTitle(name)}</bdi></b>
        {line ? <span><bdi>{line}</bdi></span> : null}
      </span>
      <span className="r34-play" aria-hidden>
        <svg className="r34-arrow" width="22" height="12" viewBox="0 0 22 12"><path d="M21 6H2M7 1 2 6l5 5" /></svg>
      </span>
    </button>
  );
}
