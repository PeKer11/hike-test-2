"use client";

import { AdvancedMarker, InfoWindow, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useState, type ReactNode } from "react";

import { GROUPS, type Group } from "@/components/map/top-rated-groups";
import { GooglePlaceCard } from "@/components/map/GooglePlaceCard";
import { CheckIcon, PlusIcon, StarIcon } from "@/components/ui/icons";
import { distanceM, namesOverlap } from "@/lib/places/match";
import { searchAround } from "@/lib/places/nearby-search";
import { notableEnabled, socialEnabled } from "@/lib/social/flag";
import type { Attraction, AttractionCategory } from "@/lib/types";

/** One thing on the layer, whichever source it came from. */
interface Item {
  key: string;
  source: "google" | "notable" | "community";
  group?: Group;
  name: string;
  lat: number;
  lng: number;
  attraction: Attraction;
  // google
  rating?: number;
  ratingCount?: number;
  placeId?: string;
  // notable
  kind?: string;
  wikidataId?: string;
  // community
  supporters?: number;
  tags?: string[];
  reviews?: string[];
}

interface RecommendedApi {
  poiKey: string;
  name: string;
  category: string;
  lat: number;
  lng: number;
  supporters: number;
  tags: string[];
  reviews: string[];
}

interface NotableApi {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
}

const KIND_CATEGORY: [RegExp, AttractionCategory][] = [
  [/museum|gallery/i, "museum"],
  [/viewpoint|lookout/i, "viewpoint"],
  [/church|synagogue|mosque|monastery|shrine|temple/i, "religious"],
  [/park|reserve|waterfall|spring|cave|beach|forest|nature|lake/i, "nature"],
];

const GOOGLE_CATEGORY: [RegExp, AttractionCategory][] = [
  [/restaurant|cafe|bakery|food|bar|coffee/i, "food"],
  [/museum|art_gallery/i, "museum"],
  [/park|hiking|beach|garden|natural/i, "nature"],
  [/worship|church|synagogue|mosque/i, "religious"],
];

const GROUP_CATEGORY: Record<Group, AttractionCategory> = { food: "food", nature: "nature", culture: "museum", sights: "landmark" };
const MIN_RATING = 4.0;
const MIN_RATINGS = 25;
const PER_GROUP = 5;
/** Rating x log(reviews), halved at radius/5 of distance: near places beat slightly better far ones. */
const placeScore = (rating: number, count: number, distM: number, radius: number) => (rating * Math.log10(count + 1)) / (1 + distM / (radius / 5));
const COPY = {
  en: { loading: "Loading…", none: "No highly rated place found around here", failed: "Could not load top-rated places", add: "Add to walk", added: "Added to walk", reviews: (n: number) => `${n.toLocaleString("en")} Google reviews`, seeReviews: "See reviews", signIn: "Sign in to see recommendations", noneExtra: "No recommended or notable place found in this area yet", failedExtra: "Could not load recommendations", notable: "Notable place", source: "Source: Wikidata", byOne: "Recommended by a Traike user", byMany: (n: number) => `Recommended by ${n} Traike users`, aUser: "a Traike user", data: "Data: Google Maps" },
  he: { loading: "טוען…", none: "לא נמצאו כאן מקומות עם דירוג גבוה", failed: "לא הצלחתי לטעון מקומות מדורגים", add: "הוספה להליכה", added: "נוסף להליכה", reviews: (n: number) => `${n.toLocaleString("he")} ביקורות בגוגל`, seeReviews: "לביקורות", signIn: "צריך להתחבר כדי לראות המלצות", noneExtra: "עוד אין כאן מקומות מומלצים או מיוחדים", failedExtra: "לא הצלחתי לטעון המלצות", notable: "מקום מיוחד", source: "מקור: Wikidata", byOne: "הומלץ על ידי מטייל/ת ב-Traike", byMany: (n: number) => `הומלץ על ידי ${n} מטיילים ב-Traike`, aUser: "מטייל/ת ב-Traike", data: "נתונים: Google Maps" },
} as const;
type Lang = keyof typeof COPY;

function AddToWalkButton({ attraction, onAdd, added, lang }: { attraction: Attraction; onAdd?: (a: Attraction) => void; added: boolean; lang: Lang }) {
  if (!onAdd) return null;
  return (
    <button type="button" disabled={added} onClick={() => onAdd(attraction)} className="mt-1 inline-flex items-center gap-1 rounded-full bg-terra px-3 py-1 text-[13px] font-medium text-on-accent disabled:bg-forest/70">
      {added ? <CheckIcon className="h-4 w-4" /> : <PlusIcon className="h-4 w-4" />}
      {added ? COPY[lang].added : COPY[lang].add}
    </button>
  );
}

const pin = (bg: string, border: string, glyph: ReactNode, size: number) => (
  <span style={{ display: "flex", alignItems: "center", justifyContent: "center", width: size, height: size, borderRadius: 9999, background: bg, border: `2px solid ${border}`, color: "#fff", fontSize: 13, lineHeight: 1, boxShadow: "0 1px 4px rgba(0,0,0,0.35)" }}><span style={{ width: "62%", height: "62%", display: "flex" }}>{glyph}</span></span>
);

/** Notable (Wikidata) places: a gold star with a white rim and a soft shadow. */
const goldStar = (
  <svg width="30" height="30" viewBox="0 0 24 24" style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.45))" }} aria-hidden="true">
    <defs>
      <linearGradient id="traike-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffe066" />
        <stop offset="1" stopColor="#f5a800" />
      </linearGradient>
    </defs>
    <path d="M12 2.2l2.9 6.1 6.7.8-4.9 4.6 1.3 6.6L12 16.9l-6 3.4 1.3-6.6-4.9-4.6 6.7-.8z" fill="url(#traike-gold)" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

/**
 * Google-map version of the recommended layer. "Top rated" is the main control: Google's own ranking of
 * places around the map centre (rating + number of reviews), with Wikidata notable places and Traike-user
 * recommendations as the secondary "Recommended" layer. Google data is shown only on this Google map.
 */
export function GoogleRecommendedLayer({ enabled, onNote, onAddToWalk, addedIds = [], lang = "en" }: { enabled: boolean; onNote?: (note: string) => void; onAddToWalk?: (place: Attraction) => void; addedIds?: string[]; lang?: Lang }) {
  const t = COPY[lang];
  const map = useMap();
  const placesLib = useMapsLibrary("places");
  const [top, setTop] = useState<Item[]>([]);
  const [extra, setExtra] = useState<Item[] | null>(null);
  const [note, setNote] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [reviewsFor, setReviewsFor] = useState<string | null>(null);

  const showTop = async () => {
    if (!map || !placesLib) return;
    const c = map.getCenter();
    if (!c) return;
    setNote(t.loading);
    // One search for every kind of place (R6-5), grouped here: a food-heavy area still shows a few of each group.
    const radius = Math.max(...(Object.values(GROUPS).map((g) => g.radius)));
    const found = await searchAround(placesLib as never, { lat: c.lat(), lng: c.lng() }, { lang, radius });
    if (!found.ok) return setNote(found.message);
    const items = (Object.keys(GROUPS) as Group[]).flatMap((group) =>
      found.places
        .filter((p) => p.group === group && (p.rating ?? 0) >= MIN_RATING && (p.ratingCount ?? 0) >= MIN_RATINGS)
        .map((p) => ({ p, score: placeScore(p.rating ?? 0, p.ratingCount ?? 0, p.distM, GROUPS[group].radius) }))
        .sort((a, z) => z.score - a.score)
        .slice(0, PER_GROUP)
        .map(({ p }): Item => ({
          key: `g-${p.placeId}`,
          source: "google",
          group,
          name: p.name || "Place",
          lat: p.lat,
          lng: p.lng,
          rating: p.rating,
          ratingCount: p.ratingCount,
          placeId: p.placeId,
          // Only the place id is kept as the stop's identity; the Google card re-fetches name/rating when shown.
          attraction: { id: `google-${p.placeId}`, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: GOOGLE_CATEGORY.find(([re]) => re.test(p.primaryType ?? ""))?.[1] ?? GROUP_CATEGORY[group], avgVisitMinutes: 20, tags: { source: "google" } },
        })),
    );
    setNote(items.length ? "" : t.none);
    setTop(items);
  };

  const showExtra = async () => {
    if (!map) return;
    const b = map.getBounds();
    const c = map.getCenter();
    if (!b || !c) return;
    const ne = b.getNorthEast();
    const sw = b.getSouthWest();
    const half = 0.24;
    const clamp = (lo: number, hi: number, mid: number, h: number) => [Math.max(lo, mid - h), Math.min(hi, mid + h)] as const;
    const [south, north] = clamp(sw.lat(), ne.lat(), c.lat(), half);
    const [west, east] = clamp(sw.lng(), ne.lng(), c.lng(), half);
    const [nSouth, nNorth] = clamp(sw.lat(), ne.lat(), c.lat(), 0.05);
    const [nWest, nEast] = clamp(sw.lng(), ne.lng(), c.lng(), 0.05);
    setNote(t.loading);
    try {
      const [community, wiki] = await Promise.all([
        socialEnabled() ? fetch(`/api/places/recommended?south=${south}&west=${west}&north=${north}&east=${east}`) : null,
        notableEnabled() ? fetch(`/api/places/notable?south=${nSouth}&west=${nWest}&north=${nNorth}&east=${nEast}`) : null,
      ]);
      if (community?.status === 401 && !wiki) return setNote(t.signIn);
      const found = community?.ok ? ((await community.json()) as { places: RecommendedApi[] }).places : [];
      const around = wiki?.ok ? ((await wiki.json()) as { places: NotableApi[] }).places : [];
      const items: Item[] = [
        ...found.map((p) => ({
          key: p.poiKey,
          source: "community" as const,
          name: p.name,
          lat: p.lat,
          lng: p.lng,
          supporters: p.supporters,
          tags: p.tags,
          reviews: p.reviews,
          attraction: { id: p.poiKey, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: p.category as AttractionCategory, avgVisitMinutes: 15, tags: {} },
        })),
        ...around.map((p) => ({
          key: `wd-${p.id}`,
          source: "notable" as const,
          name: p.name,
          lat: p.lat,
          lng: p.lng,
          kind: p.kind,
          wikidataId: p.id,
          attraction: { id: `wikidata-${p.id}`, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: KIND_CATEGORY.find(([re]) => re.test(p.kind))?.[1] ?? "landmark", avgVisitMinutes: 15, tags: { source: "wikidata" } },
        })),
      ];
      setExtra(items);
      setNote(items.length ? "" : t.noneExtra);
    } catch {
      setNote(t.failedExtra);
    }
  };

  // A secondary place that is the same as a Google top-rated one is shown once, as the Google one.
  const secondary = (extra ?? []).filter((e) => !top.some((g) => distanceM(g.lat, g.lng, e.lat, e.lng) <= 60 && namesOverlap(g.name, e.name)));
  const all = [...top, ...secondary];
  const open = all.find((i) => i.key === openKey);
  const withExtra = socialEnabled() || notableEnabled();
  // The toggle lives in Details; this layer follows it. Turning on searches around the map centre, off clears.
  useEffect(() => {
    if (!enabled) {
      setTop([]);
      setExtra(null);
      setNote("");
      return;
    }
    if (!map || !placesLib) return;
    void showTop();
    if (withExtra) void showExtra();
    // Search once per switch-on (or when the map and Places library become ready), never on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, map, placesLib]);
  useEffect(() => {
    onNote?.(note);
  }, [note, onNote]);

  return (
    <>
      {all.map((i) => (
        <AdvancedMarker key={i.key} position={{ lat: i.lat, lng: i.lng }} onClick={() => setOpenKey(i.key)} zIndex={i.source === "google" ? 300 : 200}>
          {i.source === "google" ? (
            <div className="flex items-center gap-1" data-testid="top-rated-marker">
              {pin(GROUPS[i.group ?? "sights"].color, "#fff", GROUPS[i.group ?? "sights"].glyph, 32)}
            </div>
          ) : i.source === "notable" ? (
            goldStar
          ) : (
            pin("#fff", "#c2652f", <StarIcon filled className="h-full w-full text-[#c2652f]" />, 26)
          )}
        </AdvancedMarker>
      ))}
      {open ? (
        <InfoWindow position={{ lat: open.lat, lng: open.lng }} pixelOffset={[0, -16]} onCloseClick={() => { setOpenKey(null); setReviewsFor(null); }}>
          <div dir={lang === "he" ? "rtl" : "ltr"} className="space-y-1" style={{ minWidth: 240 }}>
            <div className="text-sm font-semibold">{open.name}</div>
            {open.source === "google" ? (
              <>
                <div className="text-[13px] text-charcoal/80">
                  {GROUPS[open.group ?? "sights"].label} · <StarIcon filled className="inline h-3.5 w-3.5 align-[-2px]" /> <bdi>{open.rating?.toFixed(1)}</bdi> · <bdi>{t.reviews(open.ratingCount ?? 0)}</bdi>
                </div>
                {reviewsFor === open.key ? (
                  <GooglePlaceCard name={open.name} lat={open.lat} lng={open.lng} placeId={open.placeId} startWithReviews />
                ) : (
                  <div>
                    <button type="button" className="text-[13px] underline" onClick={() => setReviewsFor(open.key)}>
                      {t.seeReviews}
                    </button>
                  </div>
                )}
              </>
            ) : null}
            {open.source === "notable" ? (
              <>
                <div className="text-[13px] text-charcoal/80">{t.notable} · {open.kind}</div>
                <a className="text-[13px] underline" href={`https://www.wikidata.org/wiki/${open.wikidataId}`} target="_blank" rel="noreferrer">
                  {t.source}
                </a>
                <GooglePlaceCard name={open.name} lat={open.lat} lng={open.lng} />
              </>
            ) : null}
            {open.source === "community" ? (
              <>
                <div className="text-[13px] text-charcoal/80">{open.supporters === 1 ? t.byOne : t.byMany(open.supporters ?? 0)}</div>
                {open.tags?.length ? <div className="text-[13px] text-charcoal/80">{open.tags.join(" · ")}</div> : null}
                {open.reviews?.map((r, n) => (
                  <blockquote key={n} className="border-l-2 border-terra/50 pl-2 text-[13px] text-charcoal/80">
                    {r} <span className="text-charcoal/80">— {t.aUser}</span>
                  </blockquote>
                ))}
                <GooglePlaceCard name={open.name} lat={open.lat} lng={open.lng} />
              </>
            ) : null}
            <div>
              <AddToWalkButton attraction={open.attraction} onAdd={onAddToWalk} added={addedIds.includes(open.attraction.id)} lang={lang} />
            </div>
          </div>
        </InfoWindow>
      ) : null}
    </>
  );
}
