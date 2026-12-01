"use client";

import type { ReactNode } from "react";

import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { SEG_WRAP, segCell } from "@/components/ui/panel-style";

type Lang = "en" | "he";

const COPY = {
  en: { mapView: "Map view", baseMap: "Base map", map: "Map", satellite: "Satellite", dayNight: "Day / night" },
  he: { mapView: "תצוגת מפה", baseMap: "מפת בסיס", map: "מפה", satellite: "לוויין", dayNight: "יום / לילה" },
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

/** How it sits outside a walk. The place layers are pills on the map itself. */
export function MapOptionsCard({
  mapType,
  onMapType,
  showMapType,
  lang = "en",
}: {
  lang?: Lang;
  mapType: "map" | "satellite";
  onMapType: (type: "map" | "satellite") => void;
  showMapType: boolean;
}) {
  return <DisplaySection mapType={mapType} onMapType={onMapType} showMapType={showMapType} lang={lang} />;
}
