"use client";

import type { ReactNode } from "react";

import { GROUPS } from "@/components/map/top-rated-groups";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { SEG_WRAP, chipCell, segCell } from "@/components/ui/panel-style";

type Lang = "en" | "he";

const COPY = {
  en: { mapView: "Map view", baseMap: "Base map", map: "Map", satellite: "Satellite", dayNight: "Day / night", placesAround: "Places around", topRated: "Top-rated places on the map", on: "On", off: "Off" },
  he: { mapView: "תצוגת מפה", baseMap: "מפת בסיס", map: "מפה", satellite: "לוויין", dayNight: "יום / לילה", placesAround: "מקומות בסביבה", topRated: "מקומות מדורגים על המפה", on: "פעיל", off: "כבוי" },
} as const;

const CARD = "mx-auto w-full max-w-[440px] space-y-3 border-b border-tk-hair bg-cream px-4 py-3 font-app-sans";

/** Base map and day/night. `id` is where the layers glyph scrolls to: only the copy shown on a walk gets one. */
export function DisplaySection({
  id,
  mapType,
  onMapType,
  showMapType,
  children,
  lang = "en",
}: {
  lang?: Lang;
  id?: string;
  mapType: "map" | "satellite";
  onMapType: (type: "map" | "satellite") => void;
  /** Only the Google map has a satellite view. */
  showMapType: boolean;
  /** More display switches (voice, walked path) that belong with these. */
  children?: ReactNode;
}) {
  const t = COPY[lang];
  return (
    <section id={id} aria-label={t.mapView} className={CARD}>
      {showMapType ? (
        <div role="radiogroup" aria-label={t.baseMap} className={SEG_WRAP}>
          <button type="button" role="radio" aria-checked={mapType === "map"} onClick={() => onMapType("map")} className={segCell(mapType === "map")}>
            {t.map}
          </button>
          <button type="button" role="radio" aria-checked={mapType === "satellite"} onClick={() => onMapType("satellite")} className={segCell(mapType === "satellite")}>
            {t.satellite}
          </button>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <span className="text-[15px] text-charcoal">{t.dayNight}</span>
        <ThemeToggle />
      </div>
      {children}
    </section>
  );
}

/** The top-rated layer (Google map only) with its legend and note. */
export function PlacesSection({ topRated, onTopRated, topRatedNote, lang = "en" }: { topRated?: boolean; onTopRated?: (on: boolean) => void; topRatedNote: string; lang?: Lang }) {
  if (!onTopRated) return null;
  const t = COPY[lang];
  return (
    <section aria-label={t.placesAround} className={CARD}>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(topRated)}
        onClick={() => onTopRated(!topRated)}
        className={`${chipCell(Boolean(topRated))} w-full justify-between`}
      >
        <span>{t.topRated}</span>
        <span aria-hidden>{topRated ? t.on : t.off}</span>
      </button>
      {topRated ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-charcoal">
          {Object.values(GROUPS).map((g) => (
            <span key={g.label} className="flex items-center gap-1">
              <span className="inline-flex h-4 w-4 rounded-full p-0.5 text-white" style={{ background: g.color }}>{g.glyph}</span>
              {g.label}
            </span>
          ))}
        </div>
      ) : null}
      {topRatedNote ? <p className="text-[13px] text-charcoal/80">{topRatedNote}</p> : null}
    </section>
  );
}

/** All of it, one after the other: how it sits outside a walk. */
export function MapOptionsCard({
  mapType,
  onMapType,
  showMapType,
  topRated,
  onTopRated,
  topRatedNote,
  lang = "en",
}: {
  lang?: Lang;
  mapType: "map" | "satellite";
  onMapType: (type: "map" | "satellite") => void;
  showMapType: boolean;
  topRated?: boolean;
  onTopRated?: (on: boolean) => void;
  topRatedNote: string;
}) {
  return (
    <div className="space-y-0">
      <DisplaySection mapType={mapType} onMapType={onMapType} showMapType={showMapType} lang={lang} />
      <PlacesSection topRated={topRated} onTopRated={onTopRated} topRatedNote={topRatedNote} lang={lang} />
    </div>
  );
}
