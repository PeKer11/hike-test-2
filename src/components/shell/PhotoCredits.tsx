"use client";

import { useState } from "react";

import { VIBES } from "@/components/route/plan-copy";
import { BTN_ALT } from "@/components/ui/panel-style";
import { CC_BY_URL, PHOTO_CREDITS } from "@/lib/photo-credits";

const COPY = {
  en: { row: "Photo credits", close: "Close", source: "Source", licence: "Licence" },
  he: { row: "קרדיטים לתמונות", close: "סגירה", source: "למקור", licence: "רישיון" },
} as const;

const ROW = "flex min-h-14 w-full items-center justify-between gap-3 px-4 py-[10px] text-start text-[16px] font-semibold text-tk-ink";

/** Me: one row that opens the CC BY credits for the tile photos. */
export function PhotoCredits({ lang }: { lang: "he" | "en" }) {
  const t = COPY[lang];
  const [open, setOpen] = useState(false);
  return (
    <>
      <section aria-label={t.row}>
        <button type="button" onClick={() => setOpen(true)} className={ROW} aria-haspopup="dialog" data-testid="photo-credits-open">
          {t.row}
          <span aria-hidden className="text-charcoal/50 rtl:-scale-x-100">›</span>
        </button>
      </section>
      {open ? (
        <div role="dialog" aria-modal="true" aria-label={t.row} data-testid="photo-credits" className="fixed inset-0 z-[950] flex flex-col bg-[var(--tk-card2)] text-tk-ink lg:start-[72px]">
          <div className="flex items-center justify-between gap-3 border-b-2 border-[var(--tk-edge)] px-4 py-3">
            <h2 className="tk-sec-title !text-[32px]" style={{ color: "var(--tk-card2-ink)" }}>{t.row}</h2>
            <button type="button" onClick={() => setOpen(false)} className={`${BTN_ALT} min-h-[44px] px-4`}>{t.close}</button>
          </div>
          <ul className="flex-1 overflow-y-auto px-4 pb-28 lg:pb-8">
            {PHOTO_CREDITS.map((c) => {
              const v = VIBES.find((x) => x.id === c.id);
              return (
                <li key={c.id} className="border-b border-tk-hair py-4">
                  <p className="text-[28px] font-bold leading-[1.05]" style={{ fontFamily: "var(--tk-disp)" }}>{v ? v[lang] : c.id}</p>
                  <p dir="ltr" className="mt-1 text-start text-[16px] leading-[22px]">
                    “{c.title}” by {c.author}, CC BY 2.0
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <a href={c.source} target="_blank" rel="noopener noreferrer" className={`${BTN_ALT} inline-flex min-h-[44px] items-center px-4 no-underline`}>{t.source}</a>
                    <a href={CC_BY_URL} target="_blank" rel="noopener noreferrer" className={`${BTN_ALT} inline-flex min-h-[44px] items-center px-4 no-underline`}>{t.licence}</a>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </>
  );
}
