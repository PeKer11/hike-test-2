"use client";

import { PlanTopBar } from "@/components/shell/PlanTopBar";
import type { WalksSummary } from "@/lib/hooks/useWalksSummary";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";

const COPY = {
  en: { title: "My walks", walks: (n: number) => `${n} ${n === 1 ? "walk" : "walks"}`, km: "km", add: "New route" },
  he: { title: "המסלולים שלי", walks: (n: number) => (n === 1 ? "הליכה אחת" : `${n} הליכות`), km: "ק״מ", add: "מסלול חדש" },
} as const;

const PLUS = (
  <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
);

/** The top of Walks and Friends (round 36): the Home-style top bar, the walked count with kilometres, the large title and the orange + (new route). No picture. */
export function WalksBand({ lang, summary, actions, onNewRoute }: { lang: "he" | "en"; summary: WalksSummary | null; /** Kept for callers; the band no longer draws a picture. */ art?: "walks" | "friends"; actions?: React.ReactNode; /** Shows the + at the end of the title row; it does what the old "new route" buttons did. */ onNewRoute?: () => void }) {
  const t = COPY[lang];
  const units = useUnits();
  return (
    <header className="r36-wh" dir={lang === "he" ? "rtl" : "ltr"}>
      <PlanTopBar lang={lang} onCity={() => window.history.pushState(null, "", "/app?view=plan")} />
      <div className="r36-trow">
        <div className="r36-ttl">
          <h1>{t.title}</h1>
          {summary && summary.walked > 0 ? (
            <div className="r58-meta r36-sum">
              <span><bdi>{t.walks(summary.walked)}</bdi></span>
              <span><bdi>{convertKm(summary.km, units).toFixed(1)}</bdi> {units === "miles" ? distanceUnitLabel(lang, units) : t.km}</span>
            </div>
          ) : null}
        </div>
        {actions}
        {onNewRoute ? (
          <button type="button" className="r36-add" aria-label={t.add} onClick={onNewRoute}>{PLUS}</button>
        ) : null}
      </div>
    </header>
  );
}
