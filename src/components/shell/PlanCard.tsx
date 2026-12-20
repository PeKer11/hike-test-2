"use client";

import { useEffect, useState } from "react";

import { R58Icon } from "@/components/ui/r58-icons";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";

const COPY = {
  en: { km: "km", min: "min", stops: (n: number) => `${n} ${n === 1 ? "stop" : "stops"}` },
  he: { km: 'ק"מ', min: "דק׳", stops: (n: number) => `${n} תחנות` },
} as const;

/**
 * The ready plan as the design's ticket (round 58), drawn in three pieces that sit in one column and read as one card:
 * this head (name, facts, chevron), the stops list (WalkPlanResults), then `PlanTicketActions` (Save, Start walk).
 * Shows only the numbers that exist.
 */
export function PlanCard({
  lang,
  title,
  meters,
  minutes,
  stops,
  onOpen,
}: {
  lang: "he" | "en";
  title: string;
  meters: number | null;
  minutes: number | null;
  stops: number | null;
  /** The chevron: shows the first stop on the map (an unsaved plan has no details page). */
  onOpen?: () => void;
}) {
  const t = COPY[lang];
  const units = useUnits();
  const kmUnit = units === "miles" ? distanceUnitLabel(lang, units) : t.km;
  const facts = [
    meters !== null && Number.isFinite(meters) ? `${convertKm(meters / 1000, units).toFixed(1)} ${kmUnit}` : null,
    minutes !== null ? `${Math.round(minutes)} ${t.min}` : null,
    stops !== null ? t.stops(stops) : null,
  ].filter((x): x is string => x !== null);
  const body = (
    <>
      <span className="r58-grow">
        <h2 className="r35-pt" dir="auto"><bdi>{title}</bdi></h2>
        <span className="r58-meta" data-testid="plan-facts">{facts.map((f, i) => <span key={i}><bdi>{f}</bdi></span>)}</span>
      </span>
      {onOpen ? <R58Icon name="next" size="sm" className="r58-fwd mute" /> : null}
    </>
  );
  return (
    <section className="r35-pc r58-tkhead" data-testid="plan-header-totals" aria-label={title}>
      {onOpen ? <button type="button" className="r58-tkhit" onClick={onOpen}>{body}</button> : <div className="r58-tkhit">{body}</div>}
    </section>
  );
}

/** Save (plain) and the Start-walk pill: two fine gold lines on the rim, one soft shine when the plan becomes ready. */
export function PlanTicketActions({
  startLabel,
  onStart,
  startDisabled,
  saveLabel,
  onSave,
  saveDisabled,
  saved,
}: {
  startLabel: string;
  onStart: () => void;
  startDisabled?: boolean;
  saveLabel?: string;
  onSave?: () => void;
  saveDisabled?: boolean;
  saved?: boolean;
}) {
  const [shine, setShine] = useState(true);
  useEffect(() => {
    const id = window.setTimeout(() => setShine(false), 1800);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className="r35-pgo r58-tkact">
      {onSave && saveLabel ? (
        <button type="button" onClick={onSave} disabled={saveDisabled} aria-pressed={!!saved} className="r35-psave r58-plain">
          <R58Icon name="save" />
          {saveLabel}
        </button>
      ) : null}
      <button type="button" onClick={onStart} disabled={startDisabled} className={`r58-embark${shine ? " shine44" : ""}`} data-testid="plan-start" data-glow="soft">
        <span>{startLabel}</span>
        <R58Icon name="arrow" className="r58-fwd" />
        <b className="sheen44" aria-hidden />
        <b className="flash44 first44" aria-hidden />
        <b className="flash44 last44" aria-hidden />
      </button>
    </div>
  );
}
