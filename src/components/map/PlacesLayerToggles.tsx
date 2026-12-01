"use client";

import type { ReactNode, Ref } from "react";

import { PinIcon, StarIcon } from "@/components/ui/icons";

const COPY = {
  he: { places: "מקומות", rated: "מדורגים", all: "הכל מגוגל", placesLabel: "שכבת מקומות", ratedLabel: "שכבת מקומות מדורגים", allLabel: "כל המקומות מגוגל" },
  en: { places: "Places", rated: "Top rated", all: "All from Google", placesLabel: "Places layer", ratedLabel: "Top-rated places layer", allLabel: "All places from Google" },
} as const;

const PILL = "pointer-events-auto flex h-11 items-center gap-1 whitespace-nowrap rounded-full border border-forest/20 px-3 text-sm font-semibold shadow-tk-card";

function Pill({ on, label, onToggle, children }: { on: boolean; label: string; onToggle: (on: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} onClick={() => onToggle(!on)} className={`${PILL} ${on ? "bg-forest text-on-accent" : "bg-paper text-forest"}`}>
      {children}
    </button>
  );
}

/** The layer pills (and "all from Google" when `onAll` is given), on the map. `searchSlot` is where the rated layer puts "search this area" when the map has moved on. */
export function PlacesLayerToggles({ places, rated, all = false, onPlaces, onRated, onAll, lang, searchSlot, className = "", children }: {
  places: boolean;
  rated: boolean;
  onPlaces: (on: boolean) => void;
  onRated: (on: boolean) => void;
  all?: boolean;
  onAll?: (on: boolean) => void;
  lang: "he" | "en";
  searchSlot?: Ref<HTMLSpanElement>;
  className?: string;
  children?: ReactNode;
}) {
  const t = COPY[lang];
  return (
    <div data-testid="place-layer-toggles" dir={lang === "he" ? "rtl" : "ltr"} className={`pointer-events-none absolute z-[700] flex flex-wrap gap-2 ${className}`}>
      <Pill on={places} label={t.placesLabel} onToggle={onPlaces}>
        <PinIcon className="h-4 w-4" />
        {t.places}
      </Pill>
      <Pill on={rated} label={t.ratedLabel} onToggle={onRated}>
        <StarIcon filled={rated} className="h-4 w-4" />
        {t.rated}
      </Pill>
      {onAll ? (
        <Pill on={all} label={t.allLabel} onToggle={onAll}>
          <PinIcon className="h-4 w-4" />
          {t.all}
        </Pill>
      ) : null}
      {children}
      <span ref={searchSlot} className="contents" />
    </div>
  );
}
