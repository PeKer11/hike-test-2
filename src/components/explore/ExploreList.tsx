"use client";

import type { Group } from "@/components/map/top-rated-groups";
import { R58Icon } from "@/components/ui/r58-icons";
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
    nearRoute: "עד 400 מ׳ מהמשך המסלול",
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
    nearRoute: "Within 400 m of the rest of your route",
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
    <div className="r59-xlist">
      <div className="r59-xcount">
        <p>
          <bdi>{t.count(places.length)}</bdi>
        </p>
        <div role="radiogroup" aria-label={t.recommended} className="r59-sort">
          <R58Icon name="order" size="sm" />
          {(["recommended", "rating"] as const).map((mode) => (
            <button key={mode} type="button" role="radio" aria-checked={sort === mode} onClick={() => onSort(mode)}>
              {mode === "recommended" ? t.recommended : t.highest}
            </button>
          ))}
        </div>
      </div>
      {note ? <p className="r58-quiet">{note}</p> : null}
      <ul aria-label={t.title} className={places.length ? "r58-group r59-xrows" : "r59-xrows"}>
        {places.map((p) => {
          const d = distanceLabel(p.distM, lang, units);
          const added = addedIds.includes(`google-${p.placeId}`);
          return (
            <li key={p.placeId} data-testid="explore-row" className="r59-xrow">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={GROUP_ICON[p.group]} alt="" aria-hidden className="r59-xprop" />
              <button type="button" onClick={() => onOpen(p)} className="r59-xopen">
                <span dir="auto" className="r59-xname">
                  {p.name}
                </span>
                <span className="r59-xsub">
                  {p.rating !== undefined ? (
                    <span dir="ltr" className="r59-score">
                      <bdi>{p.rating.toFixed(1)}</bdi>
                      <R58Icon name="star" size="sm" />
                      {p.ratingCount ? (
                        <>
                          (<bdi>{p.ratingCount.toLocaleString("en-US")}</bdi>
                          <span className="sr-only"> {t.reviews}</span>)
                        </>
                      ) : null}
                    </span>
                  ) : null}
                  <span>
                    <bdi>{d.n}</bdi> {d.unit}
                  </span>
                </span>
              </button>
              <button type="button" disabled={added} onClick={() => onAdd(p)} aria-label={`${added ? t.added : t.add}: ${p.name}`} className="r59-xadd">
                {added ? t.added : t.add}
              </button>
            </li>
          );
        })}
      </ul>
      {/* Google's terms: a list of Places results shown outside the map carries the attribution beside it. */}
      <p className="r59-xdata">{t.data}</p>
    </div>
  );
}
