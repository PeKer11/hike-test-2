"use client";

import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";

const COPY = {
  en: { distance: "Distance", time: "Time", stops: "Stops", km: "km", min: "min" },
  he: { distance: "מרחק", time: "זמן", stops: "תחנות", km: 'ק"מ', min: "דק׳" },
} as const;

const ARROW = <path d="M21 6H2M7 1 2 6l5 5" />;

/** The ready plan as one card (round 35): the title, Distance / Time / Stops, the orange start pill and the quiet Save. Shows only numbers that exist. */
export function PlanCard({
  lang,
  title,
  meters,
  minutes,
  stops,
  startLabel,
  onStart,
  startDisabled,
  saveLabel,
  onSave,
  saveDisabled,
}: {
  lang: "he" | "en";
  title: string;
  meters: number | null;
  minutes: number | null;
  stops: number | null;
  startLabel: string;
  onStart: () => void;
  startDisabled?: boolean;
  saveLabel?: string;
  onSave?: () => void;
  saveDisabled?: boolean;
}) {
  const t = COPY[lang];
  const units = useUnits();
  const kmUnit = units === "miles" ? distanceUnitLabel(lang, units) : t.km;
  return (
    <section className="r35-pc" data-testid="plan-header-totals" aria-label={title}>
      <h2 className="r35-pt" dir="auto"><bdi>{title}</bdi></h2>
      <div className="r35-pmx">
        {meters !== null && Number.isFinite(meters) ? <span><i>{t.distance}</i><b>{convertKm(meters / 1000, units).toFixed(1)}<small>{kmUnit}</small></b></span> : null}
        {minutes !== null ? <span><i>{t.time}</i><b>{Math.round(minutes)}<small>{t.min}</small></b></span> : null}
        {stops !== null ? <span><i>{t.stops}</i><b>{stops}</b></span> : null}
      </div>
      <div className="r35-pgo">
        {onSave && saveLabel ? (
          <button type="button" onClick={onSave} disabled={saveDisabled} className="r35-psave">{saveLabel}</button>
        ) : null}
        <button type="button" onClick={onStart} disabled={startDisabled} className="tk-start-pill" data-testid="plan-start">
          {startLabel}
          <svg aria-hidden width="22" height="12" viewBox="0 0 22 12" className="ltr:-scale-x-100">{ARROW}</svg>
        </button>
      </div>
    </section>
  );
}
