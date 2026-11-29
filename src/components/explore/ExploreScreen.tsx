"use client";

import { AdvancedMarker, APIProvider, Map, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { GooglePlaceCard } from "@/components/map/GooglePlaceCard";
import { Line } from "@/components/map/GoogleMapView";
import { GROUPS, type Group } from "@/components/map/top-rated-groups";
import { CloseIcon, NavArrowIcon, PlusIcon, StarIcon } from "@/components/ui/icons";
import { WalkSheet, type SheetState } from "@/components/walk/WalkSheet";
import { distanceM } from "@/lib/places/match";
import { searchAround, sortPlaces, type NearbyPlace, type SortMode } from "@/lib/places/nearby-search";
import { notableEnabled, socialEnabled } from "@/lib/social/flag";
import type { Attraction, AttractionCategory, Coordinates } from "@/lib/types";

import { distanceLabel, EXPLORE_COPY, ExploreList, type ExploreLang } from "./ExploreList";

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? "";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID ?? "DEMO_MAP_ID";
const RADIUS_M = 1500;
/** "Search this area" shows once the map moved this share of the radius away from the last search. */
const MOVE_SHARE = 0.3;
/** During a walk: only places this close to the route. */
const NEAR_ROUTE_M = 400;
/** A chip that leaves fewer places than this asks Google once more, for that kind only. */
const MIN_LOCAL = 3;

const GROUP_CATEGORY: Record<Group, AttractionCategory> = { food: "food", nature: "nature", culture: "museum", sights: "landmark" };

export type ExploreSearch = (center: Coordinates, opts: { lang: ExploreLang; radius: number; group?: Group }) => Promise<{ ok: true; places: NearbyPlace[] } | { ok: false; message: string }>;

export interface ExploreMapProps {
  center: Coordinates;
  places: NearbyPlace[];
  selected: NearbyPlace | null;
  recenterTick: number;
  onCenterChange: (c: Coordinates) => void;
  onSelect: (p: NearbyPlace) => void;
  /** During a walk: what is left of the route, and where the walker is. */
  route?: Coordinates[];
  walker?: Coordinates;
}

/** A place from the walker's own layers (Wikidata notable, other walkers' picks): no rating, its own id. */
interface ExtraPlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: AttractionCategory;
}

export interface ExploreScreenProps {
  lang: ExploreLang;
  /** "My location", or the walk's start. */
  center: Coordinates;
  onClose: () => void;
  onAddToWalk: (place: Attraction) => void;
  addedIds?: string[];
  /** During a walk: the sheet opens at peek and lists only places near what is left of the route. */
  route?: Coordinates[];
  /** The walker's real position (GPS), drawn during a walk; absent until there is one. */
  walker?: Coordinates;
  /** Injected in tests; the default uses the Places library of the map below. */
  search?: ExploreSearch;
  renderMap?: (p: ExploreMapProps) => ReactNode;
}

/** The place as a stop: only its Google id is kept (no rating, nothing else of Google's). */
export function placeAsAttraction(p: NearbyPlace): Attraction {
  return { id: `google-${p.placeId}`, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: GROUP_CATEGORY[p.group], avgVisitMinutes: 20, tags: { source: "google" } };
}

/** Screens now open: React may mount one twice, and only the last one gone takes the history entry back. */
let openScreens = 0;

/** The phone's Back button closes the screen, like any other view: it has its own history entry while it is open. */
function useBackToClose(onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    openScreens += 1;
    if (!window.history.state?.traikeExplore) window.history.pushState({ traikeExplore: true }, "");
    const onPop = () => close.current();
    window.addEventListener("popstate", onPop);
    return () => {
      openScreens -= 1;
      window.removeEventListener("popstate", onPop);
      // Closed from inside (the close button, a place added to the walk): drop the entry, so Back is not spent on it.
      setTimeout(() => {
        if (openScreens === 0 && window.history.state?.traikeExplore) window.history.back();
      }, 0);
    };
  }, []);
}

const nearRoute = (p: { lat: number; lng: number }, route: Coordinates[]) => route.some((r) => distanceM(r.lat, r.lng, p.lat, p.lng) <= NEAR_ROUTE_M);

/**
 * "What's around" (R6-5): a full screen over the planner. A Google map centred on the walker with the places on it, and
 * the app's own bottom sheet with chips, the sort, one row per place, and Google's own card for reviews. Results live in
 * memory only and go when the screen closes; a place added to the walk keeps only its id.
 */
export function ExploreScreen(props: ExploreScreenProps) {
  if (props.search && props.renderMap) return <ExploreBody {...props} search={props.search} renderMap={props.renderMap} />;
  return (
    <APIProvider apiKey={KEY}>
      <ExploreWithGoogle {...props} />
    </APIProvider>
  );
}

function ExploreWithGoogle(props: ExploreScreenProps) {
  const lib = useMapsLibrary("places");
  const search = useCallback<ExploreSearch>(
    (center, opts) => (lib ? searchAround(lib as never, center, opts) : Promise.resolve({ ok: false as const, message: EXPLORE_COPY[opts.lang].loading })),
    [lib],
  );
  if (!lib) return <ExploreBody {...props} search={search} renderMap={(m) => <GoogleExploreMap {...m} />} ready={false} />;
  return <ExploreBody {...props} search={search} renderMap={(m) => <GoogleExploreMap {...m} />} />;
}

export function GoogleExploreMap({ center, places, selected, recenterTick, onCenterChange, onSelect, route, walker }: ExploreMapProps) {
  const map = useMap();
  // Only a tap on the button pans: the centre is read at that moment, so a moving walker does not drag the map along.
  const centerRef = useRef(center);
  centerRef.current = center;
  const seen = useRef(recenterTick);
  useEffect(() => {
    if (recenterTick === seen.current || !map) return;
    seen.current = recenterTick;
    map.panTo(centerRef.current);
  }, [recenterTick, map]);
  useEffect(() => {
    if (selected) map?.panTo({ lat: selected.lat, lng: selected.lng });
  }, [selected, map]);
  return (
    <Map
      mapId={MAP_ID}
      defaultCenter={center}
      defaultZoom={15}
      gestureHandling="greedy"
      disableDefaultUI
      onCameraChanged={(e) => onCenterChange(e.detail.center)}
      className="h-full w-full"
    >
      {route && route.length > 1 ? <Line path={route} color="#c2652f" weight={5} opacity={0.9} zIndex={100} /> : null}
      {walker ? (
        <AdvancedMarker position={walker} zIndex={500}>
          <span data-testid="explore-walker" aria-hidden className="block h-5 w-5 translate-y-1/2 rounded-full border-[3px] border-white bg-[#1a73e8] shadow-[0_1px_4px_rgba(0,0,0,0.45)]" />
        </AdvancedMarker>
      ) : null}
      {places.map((p) => (
        <AdvancedMarker key={p.placeId} position={{ lat: p.lat, lng: p.lng }} onClick={() => onSelect(p)} zIndex={selected?.placeId === p.placeId ? 400 : 300}>
          <span
            aria-hidden
            style={{ background: GROUPS[p.group].color }}
            className={`flex items-center justify-center rounded-full border-2 border-white text-white shadow-[0_1px_4px_rgba(0,0,0,0.35)] ${selected?.placeId === p.placeId ? "h-10 w-10" : "h-8 w-8"}`}
          >
            <span className="flex h-[62%] w-[62%]">{GROUPS[p.group].glyph}</span>
          </span>
        </AdvancedMarker>
      ))}
    </Map>
  );
}

function ExploreBody({ lang, center, onClose, onAddToWalk, addedIds = [], route, walker, search, renderMap, ready = true }: ExploreScreenProps & { search: ExploreSearch; renderMap: (p: ExploreMapProps) => ReactNode; ready?: boolean }) {
  const t = EXPLORE_COPY[lang];
  const walking = Boolean(route?.length);
  const [places, setPlaces] = useState<NearbyPlace[]>([]);
  const [note, setNote] = useState<string>(t.loading);
  const [chip, setChip] = useState<Group | "all" | "notable" | "community">("all");
  const [sort, setSort] = useState<SortMode>("recommended");
  const [selected, setSelected] = useState<NearbyPlace | null>(null);
  const [searchedAt, setSearchedAt] = useState<Coordinates>(center);
  const [mapCenter, setMapCenter] = useState<Coordinates>(center);
  const [recenterTick, setRecenterTick] = useState(0);
  const [sheet, setSheet] = useState<SheetState>(walking ? "peek" : "half");
  const [notable, setNotable] = useState<ExtraPlace[]>([]);
  const [community, setCommunity] = useState<ExtraPlace[]>([]);
  const busy = useRef(false);
  useBackToClose(onClose);

  const run = useCallback(
    async (at: Coordinates, group?: Group) => {
      if (busy.current) return;
      busy.current = true;
      if (!group) setNote(t.loading);
      const found = await search(at, { lang, radius: RADIUS_M, ...(group ? { group } : {}) });
      busy.current = false;
      if (!found.ok) {
        setNote(found.message);
        return;
      }
      setSearchedAt(at);
      setPlaces((cur) => {
        const next = group ? [...cur, ...found.places.filter((p) => !cur.some((c) => c.placeId === p.placeId))] : found.places;
        setNote(next.length ? "" : t.none);
        return next;
      });
    },
    [search, lang, t],
  );

  // One search when the screen opens (and the Places library is ready); never on a re-render.
  const opened = useRef(false);
  useEffect(() => {
    if (!ready || opened.current) return;
    opened.current = true;
    void run(center);
  }, [ready, run, center]);

  // The walker's own layers, when the owner turned them on: shown only when they have something here.
  useEffect(() => {
    const box = (d: number) => `south=${searchedAt.lat - d}&west=${searchedAt.lng - d}&north=${searchedAt.lat + d}&east=${searchedAt.lng + d}`;
    let cancelled = false;
    if (notableEnabled()) {
      void fetch(`/api/places/notable?${box(0.02)}`)
        .then((r) => (r.ok ? r.json() : { places: [] }))
        .then((d: { places?: Array<{ id: string; name: string; lat: number; lng: number }> }) => {
          if (!cancelled) setNotable((d.places ?? []).map((p) => ({ id: `wikidata-${p.id}`, name: p.name, lat: p.lat, lng: p.lng, category: "landmark" })));
        })
        .catch(() => undefined);
    }
    if (socialEnabled()) {
      void fetch(`/api/places/recommended?${box(0.05)}`)
        .then((r) => (r.ok ? r.json() : { places: [] }))
        .then((d: { places?: Array<{ poiKey: string; name: string; lat: number; lng: number; category: string }> }) => {
          if (!cancelled) setCommunity((d.places ?? []).map((p) => ({ id: p.poiKey, name: p.name, lat: p.lat, lng: p.lng, category: p.category as AttractionCategory })));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
    // Once per search point: the walker's position changes every few seconds and must not ask again.
  }, [searchedAt.lat, searchedAt.lng]);

  const pickChip = (next: typeof chip) => {
    setChip(next);
    setSelected(null);
    if (next === "all" || next === "notable" || next === "community") return;
    // Filter on the device first; ask Google again (one call, counted) only when too few are left.
    if (places.filter((p) => p.group === next).length < MIN_LOCAL) void run(searchedAt, next);
  };

  const shown = useMemo(() => {
    const kind = chip === "all" ? places : places.filter((p) => p.group === chip);
    return sortPlaces(walking ? kind.filter((p) => nearRoute(p, route ?? [])) : kind, sort, RADIUS_M);
  }, [places, chip, sort, walking, route]);
  const extras = chip === "notable" ? notable : chip === "community" ? community : null;

  const moved = distanceM(searchedAt.lat, searchedAt.lng, mapCenter.lat, mapCenter.lng) > MOVE_SHARE * RADIUS_M;
  const add = (p: NearbyPlace) => onAddToWalk(placeAsAttraction(p));
  const chips: Array<{ id: typeof chip; label: string }> = [
    { id: "all", label: t.all },
    ...(Object.keys(GROUPS) as Group[]).map((g) => ({ id: g, label: t.groups[g] })),
    ...(notable.length ? [{ id: "notable" as const, label: t.notable }] : []),
    ...(community.length ? [{ id: "community" as const, label: t.community }] : []),
  ];

  return (
    <div role="dialog" aria-modal="true" aria-label={t.title} dir={lang === "he" ? "rtl" : "ltr"} className="fixed inset-0 z-[750] flex flex-col bg-cream font-app-sans">
      <div className="flex-none [background:var(--tk-sky)] pt-[env(safe-area-inset-top)] text-[#FFF7EC]">
        <div className="flex h-[52px] items-center justify-between gap-2 px-3">
          <button type="button" onClick={onClose} aria-label={t.close} className="flex h-11 w-11 items-center justify-center rounded-full bg-black/15">
            <CloseIcon className="h-5 w-5" />
          </button>
          <h2 className="font-display text-[22px] [text-shadow:0_1px_10px_rgba(60,20,6,0.55)]">{t.title}</h2>
          <button
            type="button"
            onClick={() => {
              setRecenterTick((n) => n + 1);
              setMapCenter(center);
            }}
            aria-label={t.recenter}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-black/15"
          >
            <NavArrowIcon />
          </button>
        </div>
        <div role="tablist" className="flex gap-2 overflow-x-auto px-3 pb-2.5 [scrollbar-width:none]">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={chip === c.id}
              onClick={() => pickChip(c.id)}
              className={`min-h-10 flex-none rounded-full px-4 text-[15px] font-semibold ${chip === c.id ? "bg-cream text-tk-ink shadow-[0_2px_0_var(--tk-lip)]" : "bg-black/20 text-[#FFF7EC]"}`}
            >
              {c.id === "notable" ? <StarIcon filled className="me-1 inline h-4 w-4 align-[-2px]" /> : null}
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">{renderMap({ center, places: shown, selected, recenterTick, onCenterChange: setMapCenter, onSelect: (p) => { setSelected(p); setSheet("half"); }, ...(walking ? { route, ...(walker ? { walker } : {}) } : {}) })}</div>
        {moved ? (
          <button
            type="button"
            onClick={() => void run(mapCenter)}
            className="tk-btn tk-btn-primary absolute start-1/2 top-3 z-10 min-h-11 -translate-x-1/2 rtl:translate-x-1/2"
          >
            {t.searchHere}
          </button>
        ) : null}
        <WalkSheet state={sheet} onState={setSheet} label={t.sheet}>
          {selected ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 dir="auto" className="min-w-0 truncate text-[19px] font-semibold text-tk-ink">
                  {selected.name}
                </h3>
                <button type="button" onClick={() => setSelected(null)} aria-label={t.close} className="flex h-11 w-11 flex-none items-center justify-center rounded-full text-charcoal/70 hover:bg-forest/10">
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>
              <p className="text-[15px] text-charcoal/70">
                {selected.rating !== undefined ? (
                  <>
                    <StarIcon filled className="inline h-4 w-4 align-[-2px] text-terra" /> <bdi>{selected.rating.toFixed(1)}</bdi> ·{" "}
                  </>
                ) : null}
                {selected.ratingCount ? (
                  <>
                    <bdi>{selected.ratingCount.toLocaleString("en-US")}</bdi> {t.reviews} ·{" "}
                  </>
                ) : null}
                <bdi>{distanceLabel(selected.distM, lang).n}</bdi> {distanceLabel(selected.distM, lang).unit}
              </p>
              <button
                type="button"
                disabled={addedIds.includes(`google-${selected.placeId}`)}
                onClick={() => add(selected)}
                className="tk-btn tk-btn-primary min-h-[52px] w-full"
              >
                <PlusIcon className="h-5 w-5" />
                {addedIds.includes(`google-${selected.placeId}`) ? t.added : t.add}
              </button>
              {/* Google draws the reviews and their attribution itself. */}
              <GooglePlaceCard name={selected.name} lat={selected.lat} lng={selected.lng} placeId={selected.placeId} startWithReviews />
            </div>
          ) : extras ? (
            <ul aria-label={chip === "notable" ? t.notable : t.community} className="space-y-2">
              {extras.map((p) => (
                <li key={p.id} className="flex min-h-[60px] items-center gap-3 rounded-[10px] border border-tk-hair bg-paper px-3 py-2">
                  <span dir="auto" className="min-w-0 flex-1 truncate text-[17px] font-semibold text-tk-ink">
                    {p.name}
                  </span>
                  <button
                    type="button"
                    disabled={addedIds.includes(p.id)}
                    onClick={() => onAddToWalk({ id: p.id, name: p.name, coordinates: { lat: p.lat, lng: p.lng }, category: p.category, avgVisitMinutes: 15, tags: {} })}
                    aria-label={`${t.add}: ${p.name}`}
                    className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-terra text-on-accent disabled:bg-forest/70"
                  >
                    <PlusIcon className="h-5 w-5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ExploreList lang={lang} places={shown} sort={sort} onSort={setSort} onOpen={(p) => setSelected(p)} onAdd={add} addedIds={addedIds} note={note || (shown.length ? "" : t.none)} />
          )}
        </WalkSheet>
      </div>
    </div>
  );
}
