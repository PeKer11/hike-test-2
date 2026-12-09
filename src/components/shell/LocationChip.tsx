"use client";

import { useEffect, useState } from "react";

import { reverseCacheKey } from "@/lib/reverse-geocode";
import { MY_LOCATION_LABEL, START_LOCATION_EVENT, loadSavedStart } from "@/lib/start-location";

const DEFAULT_LABEL = { en: "My location", he: "המיקום שלי" } as const;

/** "הבימה, תל אביב-יפו, ישראל" reads as "הבימה, תל אביב-יפו": the first two parts. */
function shortLabel(label: string): string {
  const parts = label.split(",").map((p) => p.trim()).filter(Boolean);
  return parts.slice(0, 2).join(", ");
}

/** The town of a position, from the free reverse route: one call per rounded position per session, null on any failure. */
async function fetchCity(lat: number, lng: number, lang: "he" | "en"): Promise<string | null> {
  const key = reverseCacheKey(lat, lng, lang);
  try {
    const hit = window.sessionStorage.getItem(key);
    if (hit !== null) return hit || null;
  } catch {
    // blocked storage: ask again next time
  }
  try {
    const res = await fetch(`/api/reverse-geocode?${new URLSearchParams({ lat: String(lat), lng: String(lng), lang })}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { city?: unknown };
    const city = typeof data.city === "string" && data.city ? data.city : null;
    try {
      window.sessionStorage.setItem(key, city ?? "");
    } catch {
      // blocked storage
    }
    return city;
  } catch {
    return null;
  }
}

/** The name of the walk's start: the place the walker picked, else the town of "My location", else "My location". Read on the client only. */
export function useStartLabel(lang: "he" | "en"): string {
  const [saved, setSaved] = useState<string | null>(null);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [city, setCity] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const s = loadSavedStart();
      setSaved(s && s.label !== MY_LOCATION_LABEL ? shortLabel(s.label) : null);
      setHere(s && s.label === MY_LOCATION_LABEL ? { lat: s.coordinates.lat, lng: s.coordinates.lng } : null);
    };
    read();
    window.addEventListener(START_LOCATION_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(START_LOCATION_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  const lat = here?.lat;
  const lng = here?.lng;
  useEffect(() => {
    setCity(null);
    if (lat === undefined || lng === undefined) return;
    let live = true;
    void fetchCity(lat, lng, lang).then((c) => {
      if (live) setCity(c);
    });
    return () => {
      live = false;
    };
  }, [lat, lng, lang]);
  return saved ?? city ?? DEFAULT_LABEL[lang];
}

/** Round 13 location control, option B (champagne, no flares): shows where the walk starts; a tap changes it. */
export function LocationChip({ lang, onClick, label }: { lang: "he" | "en"; onClick: () => void; label?: string }) {
  const start = useStartLabel(lang);
  return (
    <button
      type="button"
      onClick={onClick}
      dir={lang === "he" ? "rtl" : "ltr"}
      className="tk-champagne flex h-9 min-w-0 max-w-full items-center gap-2 py-[5px] pe-[15px] ps-3 text-[16px] leading-none tracking-[0.02em]"
    >
      <span aria-hidden className="tk-champagne-ring" />
      <span className="min-w-0 truncate">{label ?? start}</span>
    </button>
  );
}
