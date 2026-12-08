"use client";

import { MoreRow, MoreSeg } from "@/components/ui/MoreSheet";
import { setChoice } from "@/lib/theme/theme";
import { useResolvedTheme } from "@/lib/theme/useResolvedTheme";

type Lang = "he" | "en";

const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
  </svg>
);
const MoonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />
  </svg>
);
export const RowIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const COPY = {
  en: { dayNight: "Day / night", day: "Day", night: "Night", baseMap: "Base map", map: "Map", satellite: "Satellite" },
  he: { dayNight: "יום / לילה", day: "יום", night: "לילה", baseMap: "סוג מפה", map: "מפה", satellite: "לוויין" },
} as const;

/** "Day / night" for the More sheet: the same choice the theme switch makes. */
export function DayNightRow({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  const choice = useResolvedTheme();
  return (
    <MoreRow icon={<SunIcon />} label={t.dayNight}>
      <MoreSeg
        label={t.dayNight}
        value={choice}
        onChange={(id) => setChoice(id === "dark" ? "dark" : "light")}
        items={[
          { id: "light", label: <SunIcon />, aria: t.day },
          { id: "dark", label: <MoonIcon />, aria: t.night },
        ]}
      />
    </MoreRow>
  );
}

/** The base map (Google only has a satellite view). */
export function BaseMapRow({ lang, mapType, onMapType }: { lang: Lang; mapType: "map" | "satellite"; onMapType: (t: "map" | "satellite") => void }) {
  const t = COPY[lang];
  return (
    <MoreRow icon={<RowIcon d="M12 3L3 8l9 5 9-5-9-5zM3 12.5l9 5 9-5" />} label={t.baseMap}>
      <MoreSeg
        label={t.baseMap}
        value={mapType}
        onChange={(id) => onMapType(id === "satellite" ? "satellite" : "map")}
        items={[
          { id: "map", label: t.map },
          { id: "satellite", label: t.satellite },
        ]}
      />
    </MoreRow>
  );
}
