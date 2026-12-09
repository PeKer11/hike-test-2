"use client";

import { AdvancedMarker, InfoWindow, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { GROUPS, type Group } from "@/components/map/top-rated-groups";
import { DistanceFromYou } from "@/components/map/DistanceFromYou";
import { GooglePlaceCard } from "@/components/map/GooglePlaceCard";
import { CheckIcon, PlusIcon, StarIcon } from "@/components/ui/icons";
import { distanceM } from "@/lib/places/match";
import { searchAround } from "@/lib/places/nearby-search";
import type { Attraction, AttractionCategory } from "@/lib/types";

/** One top-rated place on the layer. */
interface Item {
  key: string;
  group: Group;
  name: string;
  lat: number;
  lng: number;
  attraction: Attraction;
  rating?: number;
  ratingCount?: number;
  placeId?: string;
  /** Passes the top-rated bar (rating, reviews, best few per group): only these carry a star. */
  rated: boolean;
}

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
/** The layer searches by itself only when the walker can actually see what comes back. */
const MIN_AUTO_ZOOM = 13;
const SETTLE_MS = 1500;
const AUTO_GAP_MS = 60_000;
/** The same area again is answered from memory (Google's terms: memory only, never stored). */
const CACHE_M = 1500;
const CACHE_MS = 30 * 60_000;
let cache: { lat: number; lng: number; lang: string; at: number; items: Item[] } | null = null;
let lastAutoAt = 0;
export function resetRatedMemory(): void {
  cache = null;
  lastAutoAt = 0;
}
const cached = (lat: number, lng: number, lang: string) =>
  cache && cache.lang === lang && Date.now() - cache.at < CACHE_MS && distanceM(cache.lat, cache.lng, lat, lng) <= CACHE_M ? cache : null;

const COPY = {
  en: { searchHere: "Search this area", loading: "Loading…", none: "No highly rated place found around here", add: "Add to walk", added: "Added to walk", reviews: (n: number) => `${n.toLocaleString("en")} Google reviews`, seeReviews: "See reviews" },
  he: { searchHere: "חיפוש באזור הזה", loading: "טוען…", none: "לא נמצאו כאן מקומות עם דירוג גבוה", add: "להוסיף להליכה", added: "נוסף להליכה", reviews: (n: number) => `${n.toLocaleString("he")} ביקורות בגוגל`, seeReviews: "לביקורות" },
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

/** Marks a top-rated pin. Only top-rated places carry a star. */
const starBadge = (
  <span data-testid="top-rated-star" style={{ position: "absolute", top: -7, insetInlineEnd: -7, width: 18, height: 18, borderRadius: 9999, background: "#fff7ec", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 1px 2px rgba(0,0,0,0.4)" }}>
    <StarIcon filled className="h-3.5 w-3.5 text-[#e09a00]" />
  </span>
);

/**
 * The "top rated" layer: Google's own ranking of places around the map centre (rating + number of reviews), each pin
 * starred. Google data is shown only on this Google map. The free sources are RoutePlacesLayer's.
 */
export function GoogleRecommendedLayer({ enabled, showAll = false, onNote, onAddToWalk, addedIds = [], lang = "en", tapTick = 0, paused = false, cameraPlaced = true, searchSlot = null, onSpots }: {
  enabled: boolean;
  /** "All from Google": every place the same search returned, not only the top-rated ones. No extra search. */
  showAll?: boolean;
  onNote?: (note: string) => void;
  onAddToWalk?: (place: Attraction, placeId?: string) => void;
  /** Where "search this area" goes (the row of layer pills); without it, over the map. */
  searchSlot?: HTMLElement | null;
  /** The places on show, for the free layer to leave out. */
  onSpots?: (spots: { name: string; lat: number; lng: number }[]) => void;
  addedIds?: string[];
  lang?: Lang;
  /** Goes up each time the walker taps the layer on: that search is theirs, not an automatic one. */
  tapTick?: number;
  /** Something covers the map (the "what's around" screen). */
  paused?: boolean;
  /** The app has put the camera somewhere meaningful (a position, a route, a focus); until then the default centre is not searched. */
  cameraPlaced?: boolean;
}) {
  const t = COPY[lang];
  const map = useMap();
  const placesLib = useMapsLibrary("places");
  const [top, setTop] = useState<Item[]>([]);
  /** A search (or memory) answered for what is on the map now. */
  const [searched, setSearched] = useState(false);
  const [note, setNote] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [reviewsFor, setReviewsFor] = useState<string | null>(null);

  // Where the shown places were searched, and whether the walker has since moved the map away from there.
  const [away, setAway] = useState(false);
  const tapSeen = useRef(0);
  /** The centre of what is on the map now, also when that search found nothing. */
  const shownAt = useRef<{ lat: number; lng: number } | null>(null);
  const busy = useRef(false);
  const moved = useRef(false);
  const onScreen = useRef(true);

  const showTop = async (auto: boolean) => {
    if (!map || !placesLib) return;
    const c = map.getCenter();
    if (!c) return;
    setNote(t.loading);
    // One search for every kind of place (R6-5), grouped here: a food-heavy area still shows a few of each group.
    const radius = Math.max(...(Object.values(GROUPS).map((g) => g.radius)));
    const found = await searchAround(placesLib as never, { lat: c.lat(), lng: c.lng() }, { lang, radius, auto });
    // An automatic search that was refused says nothing: the walker did not ask for it.
    if (!found.ok) return setNote(auto ? "" : found.message);
    const best = new Set(
      (Object.keys(GROUPS) as Group[]).flatMap((group) =>
        found.places
          .filter((p) => p.group === group && (p.rating ?? 0) >= MIN_RATING && (p.ratingCount ?? 0) >= MIN_RATINGS)
          .map((p) => ({ p, score: placeScore(p.rating ?? 0, p.ratingCount ?? 0, p.distM, GROUPS[group].radius) }))
          .sort((a, z) => z.score - a.score)
          .slice(0, PER_GROUP)
          .map(({ p }) => p.placeId),
      ),
    );
    // Every place found is kept (memory only); the top-rated ones are marked, and "all from Google" shows the rest too.
    const items = (Object.keys(GROUPS) as Group[]).flatMap((group) =>
      found.places
        .filter((p) => p.group === group)
        .map((p): Item => ({
          key: `g-${p.placeId}`,
          group,
          name: p.name || "Place",
          lat: p.lat,
          lng: p.lng,
          rating: p.rating,
          ratingCount: p.ratingCount,
          placeId: p.placeId,
          rated: best.has(p.placeId),
          // Only the place id is kept as the stop's identity; the Google card re-fetches name/rating when shown.
          attraction: { id: `google-${p.placeId}`, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: GOOGLE_CATEGORY.find(([re]) => re.test(p.primaryType ?? ""))?.[1] ?? GROUP_CATEGORY[group], avgVisitMinutes: 20, tags: { source: "google" } },
        })),
    );
    cache = { lat: c.lat(), lng: c.lng(), lang, at: Date.now(), items };
    shownAt.current = cache;
    setAway(false);
    setNote("");
    setSearched(true);
    setTop(items);
  };

  const shown = enabled ? top.filter((i) => (showAll || i.rated) && Number.isFinite(i.lat) && Number.isFinite(i.lng)) : [];
  const open = shown.find((i) => i.key === openKey);
  const search = (auto: boolean) => {
    if (busy.current) return;
    busy.current = true;
    void showTop(auto).finally(() => (busy.current = false));
  };

  /** Shows what memory has, or searches: at once for the walker's own tap, otherwise only past the gates. */
  const consider = () => {
    if (!enabled || !map || !placesLib || paused) return;
    const c = map.getCenter();
    if (!c) return;
    const tapped = tapTick > tapSeen.current;
    const known = cached(c.lat(), c.lng(), lang);
    if (known) {
      tapSeen.current = tapTick;
      setTop(known.items);
      shownAt.current = known;
      setAway(false);
      setNote("");
      setSearched(true);
      return;
    }
    if (tapped) {
      tapSeen.current = tapTick;
      search(false);
      return;
    }
    const shown = shownAt.current;
    if (shown) return setAway(distanceM(shown.lat, shown.lng, c.lat(), c.lng()) > CACHE_M);
    if (!onScreen.current || document.visibilityState === "hidden") return;
    if (!(cameraPlaced || moved.current) || (map.getZoom?.() ?? MIN_AUTO_ZOOM) < MIN_AUTO_ZOOM) return;
    if (Date.now() - lastAutoAt < AUTO_GAP_MS) return;
    lastAutoAt = Date.now();
    search(true);
  };
  const considerRef = useRef(consider);
  considerRef.current = consider;

  // Whether the map is really on screen (hidden panels and other tabs do not count).
  useEffect(() => {
    const node = map?.getDiv?.();
    if (!node || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(([entry]) => {
      onScreen.current = entry.isIntersecting;
      if (entry.isIntersecting) considerRef.current();
    });
    seen.observe(node);
    return () => seen.disconnect();
  }, [map]);

  // A tap, a switch-on or a newly ready map is looked at right away; anything automatic waits for the map to settle.
  useEffect(() => {
    if (!enabled) {
      // Off hides the pins; what was found stays in memory.
      shownAt.current = null;
      setTop([]);
      setSearched(false);
      setAway(false);
      setNote("");
      return;
    }
    if (!map || !placesLib || paused) return;
    let timer = window.setTimeout(() => considerRef.current(), tapTick > tapSeen.current ? 0 : SETTLE_MS);
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => considerRef.current(), SETTLE_MS);
    };
    const listeners = [map.addListener?.("idle", later), map.addListener?.("dragend", () => (moved.current = true))];
    return () => {
      window.clearTimeout(timer);
      for (const l of listeners) l?.remove();
    };
  }, [enabled, map, placesLib, paused, tapTick, cameraPlaced]);
  const shownNote = note || (searched && shown.length === 0 ? t.none : "");
  useEffect(() => {
    onNote?.(shownNote);
  }, [shownNote, onNote]);
  const spotsKey = shown.map((i) => i.key).join("|");
  useEffect(() => {
    onSpots?.(shown.map(({ name, lat, lng }) => ({ name, lat, lng })));
    // `shown` is rebuilt every render; its keys say when it really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsKey, onSpots]);

  const searchHere = (
    <button
      type="button"
      onClick={() => search(false)}
      className={`${searchSlot ? "pointer-events-auto" : "absolute left-1/2 top-3 z-[600] -translate-x-1/2"} tk-champagne tk-mappill`}
    >
      {t.searchHere}
    </button>
  );

  return (
    <>
      {enabled && away ? (searchSlot ? createPortal(searchHere, searchSlot) : searchHere) : null}
      {shown.map((i) => (
        <AdvancedMarker key={i.key} position={{ lat: i.lat, lng: i.lng }} onClick={() => setOpenKey(i.key)} zIndex={300}>
          <div className="relative" data-testid="top-rated-marker">
            {pin(GROUPS[i.group].color, "#fff", GROUPS[i.group].glyph, 32)}
            {i.rated ? starBadge : null}
          </div>
        </AdvancedMarker>
      ))}
      {enabled && open ? (
        <InfoWindow position={{ lat: open.lat, lng: open.lng }} pixelOffset={[0, -16]} onCloseClick={() => { setOpenKey(null); setReviewsFor(null); }}>
          <div dir={lang === "he" ? "rtl" : "ltr"} className="space-y-1" style={{ minWidth: 240 }}>
            <div className="text-sm font-semibold">{open.name}</div>
            <DistanceFromYou at={{ lat: open.lat, lng: open.lng }} />
            <div className="text-[13px] text-charcoal/80">
              {GROUPS[open.group].label}
              {open.rating !== undefined ? (
                <>
                  {" "}· <StarIcon filled className="inline h-3.5 w-3.5 align-[-2px]" /> <bdi>{open.rating.toFixed(1)}</bdi> · <bdi>{t.reviews(open.ratingCount ?? 0)}</bdi>
                </>
              ) : null}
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
            <div>
              <AddToWalkButton attraction={open.attraction} onAdd={onAddToWalk && ((a) => { setOpenKey(null); onAddToWalk(a, open.placeId); })} added={addedIds.includes(open.attraction.id)} lang={lang} />
            </div>
          </div>
        </InfoWindow>
      ) : null}
    </>
  );
}
