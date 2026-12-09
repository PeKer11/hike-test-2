"use client";

import { AdvancedMarker, InfoWindow, useMap } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { DistanceFromYou } from "@/components/map/DistanceFromYou";
import { CheckIcon, FoodIcon, HolyIcon, MuseumIcon, PinIcon, PlusIcon, TreeIcon, ViewpointIcon } from "@/components/ui/icons";
import { clusterPlaces, labelledKeys, pickPlaces, shortName } from "@/lib/map/place-clusters";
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
  en: { hint: "Places near your route. Tapping only shows details.", add: "Add to walk", added: "Added to walk", off: (m: number) => `${m} m off the route`, onRoute: "On the route", notable: "Notable place", source: "Source: Wikidata", byOne: "Recommended by a Traike user", byMany: (n: number) => `Recommended by ${n} Traike users`, aUser: "a Traike user", kinds: { food: "Food", nature: "Nature", museum: "Museum", landmark: "Sight", viewpoint: "Viewpoint", religious: "Holy site" } },
  he: { hint: "מקומות ליד המסלול. לחיצה רק מראה פרטים, ההליכה ממשיכה", add: "להוסיף להליכה", added: "נוסף להליכה", off: (m: number) => `${m} מ׳ מהמסלול`, onRoute: "על המסלול", notable: "מקום מיוחד", source: "מקור: Wikidata", byOne: "הומלץ על ידי מטייל/ת ב-Traike", byMany: (n: number) => `הומלץ על ידי ${n} מטיילים ב-Traike`, aUser: "מטייל/ת ב-Traike", kinds: { food: "אוכל", nature: "טבע", museum: "מוזיאון", landmark: "אתר", viewpoint: "תצפית", religious: "אתר קדוש" } },
} as const;

/** One glyph per kind of place; a sight or anything else keeps the plain pin. */
const GLYPHS: Partial<Record<AttractionCategory, (p: { className?: string }) => ReactNode>> = {
  food: FoodIcon,
  museum: MuseumIcon,
  viewpoint: ViewpointIcon,
  religious: HolyIcon,
  nature: TreeIcon,
  park: TreeIcon,
};
export const glyphFor = (category: AttractionCategory) => GLYPHS[category] ?? PinIcon;

const HINT_KEY = "traike.placesHint.v1";
const HINT_MS = 8000;
const CIRCLE = "grid h-[22px] w-[22px] place-items-center rounded-full border-[1.5px] border-forest bg-cream/80 text-forest shadow-[0_1px_3px_rgba(0,0,0,0.25)]";
const HALO = { textShadow: "0 0 3px var(--tk-cream), 0 0 3px var(--tk-cream), 0 0 6px var(--tk-cream)" } as const;

/** The one-time chip, a map control at the top centre (clear of the sheet below and the route around the walker). */
function PlacesHint({ map, text, onDone }: { map: google.maps.Map; text: string; onDone: () => void }) {
  const [host] = useState(() => (typeof document === "undefined" ? null : document.createElement("div")));
  useEffect(() => {
    const position = window.google?.maps?.ControlPosition?.TOP_CENTER;
    const controls = map.controls?.[position as number];
    if (!host || !controls) return;
    controls.push(host);
    return () => {
      // After Google rejects the key its methods return nothing, and this runs as the map is swapped out.
      const at = controls.getArray()?.indexOf(host) ?? -1;
      if (at >= 0) controls.removeAt(at);
    };
  }, [map, host]);
  useEffect(() => {
    const timer = window.setTimeout(onDone, HINT_MS);
    return () => window.clearTimeout(timer);
  }, [onDone]);
  if (!host) return null;
  return createPortal(
    <button
      type="button"
      role="status"
      data-testid="places-hint"
      onClick={onDone}
      className="mx-4 mt-[120px] max-w-[320px] rounded-full bg-cream/95 px-4 py-2 text-center text-[13px] font-semibold leading-snug text-forest shadow-[0_2px_10px_rgba(0,0,0,0.25)]"
    >
      {text}
    </button>,
    host,
  );
}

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
export function RoutePlacesLayer({ enabled, routePlaces = [], ratedSpots = [], onAddToWalk, addedIds = [], lang = "en", paused = false, cameraPlaced = true, hint = false }: {
  enabled: boolean;
  routePlaces?: RoutePlace[];
  ratedSpots?: Spot[];
  onAddToWalk?: (place: Attraction) => void;
  addedIds?: string[];
  lang?: "he" | "en";
  paused?: boolean;
  cameraPlaced?: boolean;
  /** A walk is on: the first time pins show, say once that tapping one is safe. */
  hint?: boolean;
}) {
  const t = COPY[lang];
  const map = useMap();
  const [around, setAround] = useState<Item[]>([]);
  const [openKey, setOpenKeyState] = useState<string | null>(null);
  // The list a tapped bubble opens (its bubble key); only one of list and card is open at a time.
  const [listKey, setListKey] = useState<string | null>(null);
  const setOpenKey = (key: string | null) => {
    if (key) setListKey(null);
    setOpenKeyState(key);
  };
  const busy = useRef(false);
  // Where the camera is, for merging pins (it changes only when the map settles).
  const [view, setView] = useState<{ zoom: number; lat: number; lng: number; box: google.maps.LatLngBounds | null } | null>(null);
  const [hintOn, setHintOn] = useState(false);
  const hintDone = useRef(false);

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

  useEffect(() => {
    if (!enabled || !map) return;
    const read = () => {
      const c = map.getCenter?.();
      const zoom = map.getZoom?.();
      if (c && zoom !== undefined) setView({ zoom, lat: c.lat(), lng: c.lng(), box: map.getBounds?.() ?? null });
    };
    read();
    const listener = map.addListener?.("idle", read);
    return () => listener?.remove();
  }, [enabled, map]);

  const route: Item[] = routePlaces.map((p) => ({ key: `r-${p.attraction.id}`, source: "route", name: p.attraction.name, lat: p.attraction.coordinates.lat, lng: p.attraction.coordinates.lng, offRouteM: Math.round(p.offRouteM / 10) * 10, attraction: p.attraction }));
  const all = [...route, ...around.filter((a) => !route.some((r) => same(r, a)))].filter((i) => Number.isFinite(i.lat) && Number.isFinite(i.lng) && !ratedSpots.some((g) => same(g, i)) && !addedIds.includes(i.attraction.id));
  const open = all.find((i) => i.key === openKey);

  // What is drawn: places in view, at most 12 (nearest the route first), merged where pins would touch.
  const inView = view?.box ? all.filter((i) => view.box!.contains({ lat: i.lat, lng: i.lng })) : all;
  const shown = pickPlaces(inView, view ?? { lat: 0, lng: 0 });
  const bubbles = view ? clusterPlaces(shown, view.zoom) : shown.map((i) => ({ key: i.key, lat: i.lat, lng: i.lng, items: [i] }));
  const named = labelledKeys(shown, view?.zoom ?? 0);
  // The list follows its bubble: if the bubble is gone or no longer a bubble of several places, it closes.
  const listBubble = listKey ? bubbles.find((b) => b.key === listKey && b.items.length > 1) : undefined;
  useEffect(() => {
    if (listKey && !listBubble) setListKey(null);
  });

  // The first pins of a walk: the hint, once per user.
  useEffect(() => {
    if (!enabled || !hint || hintDone.current || bubbles.length === 0) return;
    hintDone.current = true;
    try {
      if (window.localStorage.getItem(HINT_KEY)) return;
      window.localStorage.setItem(HINT_KEY, "1");
    } catch {
      // No storage: it may show again next time, never twice in one visit.
    }
    setHintOn(true);
  });

  if (!enabled) return null;

  return (
    <>
      {bubbles.map((b) => {
        const one = b.items.length === 1 ? b.items[0] : null;
        if (!one) {
          return (
            <AdvancedMarker
              key={`c-${b.key}-${b.items.length}`}
              position={{ lat: b.lat, lng: b.lng }}
              onClick={() => {
                setOpenKeyState(null);
                setListKey(b.key);
              }}
              zIndex={280}
            >
              <span data-testid="place-cluster" className={`${CIRCLE} text-[13px] font-bold`}>
                {b.items.length}
              </span>
            </AdvancedMarker>
          );
        }
        const Glyph = glyphFor(one.attraction.category);
        return (
          <AdvancedMarker key={one.key} position={{ lat: one.lat, lng: one.lng }} onClick={() => setOpenKey(one.key)} zIndex={280}>
            <span data-testid="place-marker" data-category={one.attraction.category} className={`relative ${CIRCLE}`}>
              <Glyph className="h-3.5 w-3.5" />
              {named.has(one.key) ? (
                <span data-testid="place-label" style={HALO} className="pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap text-[13px] font-semibold leading-tight text-forest">
                  {shortName(one.name)}
                </span>
              ) : null}
            </span>
          </AdvancedMarker>
        );
      })}
      {hintOn && map ? <PlacesHint map={map} text={t.hint} onDone={() => setHintOn(false)} /> : null}
      {listBubble ? (
        <InfoWindow position={{ lat: listBubble.lat, lng: listBubble.lng }} pixelOffset={[0, -16]} onCloseClick={() => setListKey(null)}>
          <div dir={lang === "he" ? "rtl" : "ltr"} data-testid="place-cluster-list" style={{ minWidth: 200 }}>
            {listBubble.items.map((item) => {
              const Glyph = glyphFor(item.attraction.category);
              const kind = ((t.kinds as Record<string, string>)[item.attraction.category] ?? t.kinds.landmark);
              const where = item.source === "route" ? (item.offRouteM ? t.off(item.offRouteM) : t.onRoute) : null;
              return (
                <button
                  key={item.key}
                  type="button"
                  data-testid="place-cluster-row"
                  onClick={() => {
                    setListKey(null);
                    setOpenKey(item.key);
                  }}
                  className="flex min-h-[40px] w-full items-center gap-2 text-start text-[13px]"
                >
                  <Glyph className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{shortName(item.name)}</span>
                    <span className="block truncate text-charcoal/80">{[kind, where].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </InfoWindow>
      ) : null}
      {open ? (
        <InfoWindow position={{ lat: open.lat, lng: open.lng }} pixelOffset={[0, -16]} onCloseClick={() => setOpenKey(null)}>
          <div dir={lang === "he" ? "rtl" : "ltr"} className="space-y-1" style={{ minWidth: 200 }}>
            <div className="text-sm font-semibold">{open.name}</div>
            <DistanceFromYou at={{ lat: open.lat, lng: open.lng }} />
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
