"use client";

import type { Group } from "@/components/map/top-rated-groups";
import { PlusIcon, StarIcon } from "@/components/ui/icons";
import type { NearbyPlace, SortMode } from "@/lib/places/nearby-search";
import { formatDistance } from "@/lib/utils/geo";
import type { Units } from "@/lib/utils/units";
import { useUnits } from "@/lib/utils/use-units";

export type ExploreLang = "he" | "en";

export const EXPLORE_COPY = {
  he: {
    title: "מה יש סביבי",
    close: "סגירה",
    recenter: "למיקום שלי",
    all: "הכל",
    groups: { food: "אוכל", nature: "טבע", culture: "תרבות", sights: "מראות" } as Record<Group, string>,
    notable: "מקומות מיוחדים",
    community: "מומלצי מטיילים",
    count: (n: number) => (n === 1 ? "מקום אחד" : `${n} מקומות`),
    recommended: "מומלץ",
    highest: "הכי גבוה",
    reviews: "ביקורות",
    m: "מ׳",
    km: "ק״מ",
    add: "הוספה להליכה",
    added: "נוסף להליכה",
    searchHere: "חיפוש באזור הזה",
    loading: "טוען…",
    none: "לא נמצאו כאן מקומות",
    data: "נתונים: Google Maps",
    sheet: "הרחבה או כיווץ",
  },
  en: {
    title: "What's around",
    close: "Close",
    recenter: "My location",
    all: "All",
    groups: { food: "Food", nature: "Nature", culture: "Culture", sights: "Sights" } as Record<Group, string>,
    notable: "Notable places",
    community: "Walkers' picks",
    count: (n: number) => (n === 1 ? "1 place" : `${n} places`),
    recommended: "Recommended",
    highest: "Highest rated",
    reviews: "reviews",
    m: "m",
    km: "km",
    add: "Add to walk",
    added: "Added to walk",
    searchHere: "Search this area",
    loading: "Loading…",
    none: "No places found here",
    data: "Data: Google Maps",
    sheet: "Expand or collapse",
  },
} as const;

/** The accessory that stands for each kind of place (the app's own 3D props). */
export const GROUP_ICON: Record<Group, string> = {
  food: "/images/traike/accessories/thermos.png",
  nature: "/images/traike/accessories/tent.png",
  culture: "/images/traike/accessories/camera.png",
  sights: "/images/traike/accessories/binoculars.png",
};

export function distanceLabel(m: number, lang: ExploreLang, units: Units = "km"): { n: string; unit: string } {
  const t = EXPLORE_COPY[lang];
  if (units === "miles") {
    const [n, unit] = formatDistance(m, lang, units).split(" ");
    return { n, unit };
  }
  return m < 1000 ? { n: String(Math.round(m / 10) * 10), unit: t.m } : { n: (Math.round(m / 100) / 10).toFixed(1), unit: t.km };
}

/** The list half of "What's around": a count with the sort, one 72px row per place, and Google's attribution beside it. */
export function ExploreList({
  lang,
  places,
  sort,
  onSort,
  onOpen,
  onAdd,
  addedIds,
  note,
}: {
  lang: ExploreLang;
  places: NearbyPlace[];
  sort: SortMode;
  onSort: (mode: SortMode) => void;
  onOpen: (place: NearbyPlace) => void;
  onAdd: (place: NearbyPlace) => void;
  addedIds: string[];
  note?: string;
}) {
  const t = EXPLORE_COPY[lang];
  const units = useUnits();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[15px] font-semibold text-tk-ink">
          <bdi>{t.count(places.length)}</bdi>
        </p>
        <div role="radiogroup" aria-label={t.recommended} className="flex rounded-full bg-forest/10 p-0.5">
          {(["recommended", "rating"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={sort === mode}
              onClick={() => onSort(mode)}
              className={`min-h-9 rounded-full px-3 text-[14px] font-semibold ${sort === mode ? "bg-paper text-tk-ink shadow-tk-soft" : "text-charcoal/70"}`}
            >
              {mode === "recommended" ? t.recommended : t.highest}
            </button>
          ))}
        </div>
      </div>
      {note ? <p className="text-[15px] text-charcoal/70">{note}</p> : null}
      <ul aria-label={t.title} className="space-y-2">
        {places.map((p) => {
          const d = distanceLabel(p.distM, lang, units);
          const added = addedIds.includes(`google-${p.placeId}`);
          return (
            <li key={p.placeId} data-testid="explore-row" className="flex min-h-[72px] items-center gap-3 rounded-[10px] border border-tk-hair bg-paper px-3 py-2 shadow-[0_2px_0_var(--tk-lip)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={GROUP_ICON[p.group]} alt="" aria-hidden className="h-11 w-11 flex-none object-contain" />
              <button type="button" onClick={() => onOpen(p)} className="min-w-0 flex-1 text-start">
                <span dir="auto" className="block truncate text-[17px] font-semibold text-tk-ink">
                  {p.name}
                </span>
                <span className="block text-[14px] text-charcoal/70">
                  {p.rating !== undefined ? (
                    <>
                      <StarIcon filled className="inline h-3.5 w-3.5 align-[-2px] text-terra" /> <bdi>{p.rating.toFixed(1)}</bdi> ·{" "}
                    </>
                  ) : null}
                  {p.ratingCount ? (
                    <>
                      <bdi>{p.ratingCount.toLocaleString("en-US")}</bdi> {t.reviews} ·{" "}
                    </>
                  ) : null}
                  <bdi>{d.n}</bdi> {d.unit}
                </span>
              </button>
              <button
                type="button"
                disabled={added}
                onClick={() => onAdd(p)}
                aria-label={`${added ? t.added : t.add}: ${p.name}`}
                className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-terra text-on-accent shadow-tk-soft disabled:bg-forest/70"
              >
                <PlusIcon className="h-5 w-5" />
              </button>
            </li>
          );
        })}
      </ul>
      {/* Google's terms: a list of Places results shown outside the map carries the attribution beside it. */}
      <p className="text-[13px] font-medium text-charcoal/70">{t.data}</p>
    </div>
  );
}
