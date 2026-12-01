"use client";

import { AdvancedMarker, InfoWindow, useMap } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState } from "react";

import { CheckIcon, PinIcon, PlusIcon } from "@/components/ui/icons";
import { distanceM, namesOverlap } from "@/lib/places/match";
import { notableEnabled, socialEnabled } from "@/lib/social/flag";
import type { Attraction, AttractionCategory } from "@/lib/types";

/** A place already downloaded for the walk's route (OpenStreetMap, Wikipedia, Commons): showing it costs nothing. */
export interface RoutePlace {
  attraction: Attraction;
  /** Metres off the route. */
  offRouteM: number;
  notable: boolean;
}

export interface Spot {
  name: string;
  lat: number;
  lng: number;
}

interface Item {
  key: string;
  source: "route" | "notable" | "community";
  name: string;
  lat: number;
  lng: number;
  attraction: Attraction;
  offRouteM?: number;
  kind?: string;
  wikidataId?: string;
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

const SETTLE_MS = 1500;
const GAP_MS = 60_000;
/** The same area again is answered from memory. */
const CACHE_M = 1500;
const CACHE_MS = 30 * 60_000;
let cache: { lat: number; lng: number; at: number; items: Item[] } | null = null;
let lastFetchAt = 0;
export function resetPlacesMemory(): void {
  cache = null;
  lastFetchAt = 0;
}

const COPY = {
  en: { add: "Add to walk", added: "Added to walk", off: (m: number) => `${m} m off the route`, onRoute: "On the route", notable: "Notable place", source: "Source: Wikidata", byOne: "Recommended by a Traike user", byMany: (n: number) => `Recommended by ${n} Traike users`, aUser: "a Traike user", kinds: { food: "Food", nature: "Nature", museum: "Museum", landmark: "Sight", viewpoint: "Viewpoint", religious: "Holy site" } },
  he: { add: "להוסיף להליכה", added: "נוסף להליכה", off: (m: number) => `${m} מ׳ מהמסלול`, onRoute: "על המסלול", notable: "מקום מיוחד", source: "מקור: Wikidata", byOne: "הומלץ על ידי מטייל/ת ב-Traike", byMany: (n: number) => `הומלץ על ידי ${n} מטיילים ב-Traike`, aUser: "מטייל/ת ב-Traike", kinds: { food: "אוכל", nature: "טבע", museum: "מוזיאון", landmark: "אתר", viewpoint: "תצפית", religious: "אתר קדוש" } },
} as const;

/** Wikidata notable places and Traike-user picks around the map. Free: neither goes to Google. */
async function fetchAround(bounds: { south: number; north: number; west: number; east: number }, centre: { lat: number; lng: number }): Promise<Item[] | null> {
  const box = (half: number) => ({
    south: Math.max(bounds.south, centre.lat - half),
    north: Math.min(bounds.north, centre.lat + half),
    west: Math.max(bounds.west, centre.lng - half),
    east: Math.min(bounds.east, centre.lng + half),
  });
  const query = (b: ReturnType<typeof box>) => `south=${b.south}&west=${b.west}&north=${b.north}&east=${b.east}`;
  try {
    const [community, wiki] = await Promise.all([
      socialEnabled() ? fetch(`/api/places/recommended?${query(box(0.24))}`) : null,
      notableEnabled() ? fetch(`/api/places/notable?${query(box(0.05))}`) : null,
    ]);
    const found = community?.ok ? ((await community.json()) as { places: RecommendedApi[] }).places : [];
    const around = wiki?.ok ? ((await wiki.json()) as { places: NotableApi[] }).places : [];
    return [
      ...found.map((p): Item => ({ key: p.poiKey, source: "community", name: p.name, lat: p.lat, lng: p.lng, supporters: p.supporters, tags: p.tags, reviews: p.reviews, attraction: { id: p.poiKey, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: p.category as AttractionCategory, avgVisitMinutes: 15, tags: {} } })),
      ...around.map((p): Item => ({ key: `wd-${p.id}`, source: "notable", name: p.name, lat: p.lat, lng: p.lng, kind: p.kind, wikidataId: p.id, attraction: { id: `wikidata-${p.id}`, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: KIND_CATEGORY.find(([re]) => re.test(p.kind))?.[1] ?? "landmark", avgVisitMinutes: 15, tags: { source: "wikidata" } } })),
    ];
  } catch {
    return null; // a free extra: it fails quietly
  }
}

const same = (a: Spot, b: Spot) => distanceM(a.lat, a.lng, b.lat, b.lng) <= 60 && namesOverlap(a.name, b.name);

/**
 * The "places" layer: what our free sources already know. Tapping a pin opens our own card and never asks Google
 * anything. A place that is also a Google top-rated one (`ratedSpots`, compared in memory only) is shown as that one.
 */
export function RoutePlacesLayer({ enabled, routePlaces = [], ratedSpots = [], onAddToWalk, addedIds = [], lang = "en", paused = false, cameraPlaced = true }: {
  enabled: boolean;
  routePlaces?: RoutePlace[];
  ratedSpots?: Spot[];
  onAddToWalk?: (place: Attraction) => void;
  addedIds?: string[];
  lang?: "he" | "en";
  paused?: boolean;
  cameraPlaced?: boolean;
}) {
  const t = COPY[lang];
  const map = useMap();
  const [around, setAround] = useState<Item[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const busy = useRef(false);

  const consider = async () => {
    const c = map?.getCenter();
    const b = map?.getBounds?.();
    if (!c || !b || busy.current) return;
    const centre = { lat: c.lat(), lng: c.lng() };
    if (cache && Date.now() - cache.at < CACHE_MS && distanceM(cache.lat, cache.lng, centre.lat, centre.lng) <= CACHE_M) return setAround(cache.items);
    if (!(notableEnabled() || socialEnabled()) || Date.now() - lastFetchAt < GAP_MS) return;
    lastFetchAt = Date.now();
    busy.current = true;
    const ne = b.getNorthEast();
    const sw = b.getSouthWest();
    const items = await fetchAround({ south: sw.lat(), north: ne.lat(), west: sw.lng(), east: ne.lng() }, centre);
    busy.current = false;
    if (!items) return;
    cache = { ...centre, at: Date.now(), items };
    setAround(items);
  };
  const considerRef = useRef(consider);
  considerRef.current = consider;

  useEffect(() => {
    if (!enabled || !map || paused || !cameraPlaced) return;
    let timer = window.setTimeout(() => void considerRef.current(), SETTLE_MS);
    const listener = map.addListener?.("idle", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void considerRef.current(), SETTLE_MS);
    });
    return () => {
      window.clearTimeout(timer);
      listener?.remove();
    };
  }, [enabled, map, paused, cameraPlaced]);

  if (!enabled) return null;

  const route: Item[] = routePlaces.map((p) => ({ key: `r-${p.attraction.id}`, source: "route", name: p.attraction.name, lat: p.attraction.coordinates.lat, lng: p.attraction.coordinates.lng, offRouteM: Math.round(p.offRouteM / 10) * 10, attraction: p.attraction }));
  const all = [...route, ...around.filter((a) => !route.some((r) => same(r, a)))].filter((i) => Number.isFinite(i.lat) && Number.isFinite(i.lng) && !ratedSpots.some((g) => same(g, i)) && !addedIds.includes(i.attraction.id));
  const open = all.find((i) => i.key === openKey);

  return (
    <>
      {all.map((i) => (
        <AdvancedMarker key={i.key} position={{ lat: i.lat, lng: i.lng }} onClick={() => setOpenKey(i.key)} zIndex={280}>
          <span data-testid="place-marker" className="grid h-[26px] w-[26px] place-items-center rounded-full border-2 border-forest bg-cream text-forest shadow-[0_1px_4px_rgba(0,0,0,0.35)]">
            <PinIcon className="h-4 w-4" />
          </span>
        </AdvancedMarker>
      ))}
      {open ? (
        <InfoWindow position={{ lat: open.lat, lng: open.lng }} pixelOffset={[0, -16]} onCloseClick={() => setOpenKey(null)}>
          <div dir={lang === "he" ? "rtl" : "ltr"} className="space-y-1" style={{ minWidth: 200 }}>
            <div className="text-sm font-semibold">{open.name}</div>
            {open.source === "route" ? (
              <div className="text-[13px] text-charcoal/80">
                {(t.kinds as Record<string, string>)[open.attraction.category] ?? t.kinds.landmark} · {open.offRouteM ? t.off(open.offRouteM) : t.onRoute}
              </div>
            ) : null}
            {open.source === "notable" ? (
              <>
                <div className="text-[13px] text-charcoal/80">{t.notable} · {open.kind}</div>
                <a className="text-[13px] underline" href={`https://www.wikidata.org/wiki/${open.wikidataId}`} target="_blank" rel="noreferrer">
                  {t.source}
                </a>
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
              </>
            ) : null}
            {onAddToWalk ? (
              <button
                type="button"
                disabled={addedIds.includes(open.attraction.id)}
                onClick={() => {
                  setOpenKey(null);
                  onAddToWalk(open.attraction);
                }}
                className="mt-1 inline-flex items-center gap-1 rounded-full bg-terra px-3 py-1 text-[13px] font-medium text-on-accent disabled:bg-forest/70"
              >
                {addedIds.includes(open.attraction.id) ? <CheckIcon className="h-4 w-4" /> : <PlusIcon className="h-4 w-4" />}
                {addedIds.includes(open.attraction.id) ? t.added : t.add}
              </button>
            ) : null}
          </div>
        </InfoWindow>
      ) : null}
    </>
  );
}
