"use client";

import "leaflet/dist/leaflet.css";
import "leaflet-defaulticon-compatibility/dist/leaflet-defaulticon-compatibility.css";
import "leaflet-defaulticon-compatibility";

import { AttributionControl, MapContainer, Polyline, TileLayer, useMap } from "react-leaflet";
import { useCallback, useEffect, useRef } from "react";

import { MapClickHandler } from "@/components/map/MapClickHandler";
import { GpsDebugLine } from "@/components/map/GpsDebugLine";
import { MapGlyphs } from "@/components/map/MapGlyphs";
import { PaintedTiles } from "@/components/map/PaintedTiles";
import type { RoutePlace } from "@/components/map/RoutePlacesLayer";
import { walkedTrail } from "@/lib/map/route-colors";
import { fitPadding, overviewBounds } from "@/lib/map/route-overview";
import { boundsOf } from "@/lib/utils/geo";
import { useResolvedTheme } from "@/lib/theme/useResolvedTheme";
import { useFollowPause } from "@/lib/hooks/useFollowPause";
import { useHudReaim } from "@/lib/hooks/useHudReaim";
import { aheadBounds, REAIM_MAX_ZOOM } from "@/lib/map/route-ahead";
import { WALK_FOLLOW_ZOOM } from "@/lib/walk/walk-cadence";
import { useIsPhone } from "@/lib/hooks/useIsPhone";
import { CurrentPositionMarker } from "@/components/map/CurrentPositionMarker";
import { MapMarkers, type StopFocus } from "@/components/map/MapMarkers";
import { OptionPreviewLines, type PreviewRoute } from "@/components/map/OptionPreviewLines";
import { ExtraAttribution } from "@/components/map/ExtraAttribution";
import { PoiCallouts } from "@/components/map/PoiCallouts";
import { RecommendedLayer } from "@/components/map/RecommendedLayer";
import { PreviewMarkers } from "@/components/map/PreviewMarkers";
import { RoutePolyline } from "@/components/map/RoutePolyline";
import { WORLDCOVER_ATTRIBUTION } from "@/lib/types/landcover";
import { DEFAULT_TILE_URL, getTileAttribution, getTileUrl } from "@/lib/map/tile-config";
import type { Attraction, Coordinates, Waypoint } from "@/lib/types";
import type { HeadingStore } from "@/lib/walk/heading-store";
import type { Announcement } from "@/lib/walk/poi-announcer";

export interface MapViewProps {
  waypoints: Waypoint[];
  routeGeometry: Coordinates[];
  /** The path already walked, drawn in a muted colour under the remaining route. */
  walkedGeometry?: Coordinates[];
  center: Coordinates;
  focusTick?: number;
  zoom: number;
  onMapClick: (coordinates: Coordinates) => void;
  currentPosition?: Coordinates;
  /** How sure the position is, in metres: drawn as a soft halo around the dot. */
  currentAccuracyM?: number;
  /** Which way the walker faces, degrees clockwise from north; the dot shows an arrowhead only while there is one. */
  currentHeadingDeg?: number | null;
  /** The live heading store: the beam turns from it in the DOM, with no React render (see `useWalkerHeading`). */
  headingStore?: HeadingStore;
  followPosition?: boolean;
  /** Places found from free text but not accepted into a walk yet. */
  previewPlaces?: Attraction[];
  /** Stops the walker has pinned, drawn with a ring — see `MapMarkers`. */
  pinnedIds?: string[];
  /** Present only while the markers on screen are a walk's own stops. */
  onTogglePin?: (waypointId: string) => void;
  /** Present: a stop's popup offers "Remove from walk". */
  onRemoveStop?: (waypointId: string) => void;
  /** Stops already visited: they cannot be removed. */
  visitedIds?: string[];
  /** A walk HUD covers the map's bottom edge: keep the attribution above it. */
  hudInset?: boolean;
  /** Base map: our own Details control drives this (Google map only). */
  mapType?: "map" | "satellite";
  /** Walking only: the one stop whose name is shown on the map; null = none, undefined = label every stop. */
  nextStopId?: string | null;
  /** Top-rated layer on/off (Google map only), driven from Details. */
  topRated?: boolean;
  /** With the rated layer on: show every place Google's search returned, not only the starred ones (no extra search). */
  googleAll?: boolean;
  onTopRatedNote?: (note: string) => void;
  /** Goes up each time the walker taps the top-rated layer on. */
  topRatedTap?: number;
  /** Something covers the map: the top-rated layer does not search. */
  mapCovered?: boolean;
  /** The layers glyph: open the Details sheet at its display section. */
  onOpenDetails?: () => void;
  /** Map mode (walking): the button's state and its tap. */
  mapFull?: boolean;
  onMapFull?: (on: boolean) => void;
  /** The free "places" layer (Google map only): on/off, the walk's own route places, and "add" from one of its cards. */
  placesLayer?: boolean;
  routePlaces?: RoutePlace[];
  onAddPlace?: (place: Attraction) => void;
  /** "Add to walk" on a top-rated place; absent = no button. */
  onAddRated?: (place: Attraction, placeId?: string) => void;
  ratedSearchSlot?: HTMLElement | null;
  /** Places the walker is being told about right now (walking only). */
  callouts?: Announcement[];
  onCalloutSelect?: (announcement: Announcement) => void;
  /** Dashed previews of the directions on offer after a collapse. */
  previewRoutes?: PreviewRoute[];
  /** Extra data-source credits (e.g. Open-Meteo while the companion uses weather). */
  extraAttribution?: string[];
  /** "Add to walk" on a Recommended-layer place; the layer shows no button without it. */
  onAddToWalk?: (place: Attraction) => void;
  addedIds?: string[];
  /** Fit the view around this path once (a saved walk shown from the list). */
  fitPath?: Coordinates[];
  /** The screen's language, for the labels on the map's own controls. */
  lang?: "he" | "en";
  /** Pan to this stop and open its popup (a new `seq` repeats it). */
  focusStop?: StopFocus | null;
  /** A stop's popup closed (by the walker, or because another opened). */
  onStopPopupClose?: (waypointId: string) => void;
}

function MapViewport({ center, zoom, focusTick = 0 }: { center: Coordinates; zoom: number; focusTick?: number }) {
  const map = useMap();

  useEffect(() => {
    map.setView([center.lat, center.lng], zoom);
  }, [map, center.lat, center.lng, zoom, focusTick]);

  return null;
}

function MapSizeInvalidator() {
  const map = useMap();

  useEffect(() => {
    const invalidate = () => {
      map.invalidateSize();
    };

    const frameId = window.requestAnimationFrame(() => {
      invalidate();
      window.setTimeout(invalidate, 150);
    });

    window.addEventListener("resize", invalidate);
    window.addEventListener("orientationchange", invalidate);

    // The map now lives in a box that resizes without the window resizing —
    // expanding/collapsing the planner frame on /app. Without this, Leaflet
    // keeps the old pixel size and the tiles come out cropped or grey.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(invalidate);
    observer?.observe(map.getContainer());

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", invalidate);
      window.removeEventListener("orientationchange", invalidate);
      observer?.disconnect();
    };
  }, [map]);

  return null;
}

function FitPath({ path }: { path?: Coordinates[] }) {
  const map = useMap();
  useEffect(() => {
    const b = path ? boundsOf(path) : null;
    if (!b) return;
    // A short map strip (phones 664-740 tall: about 145 px) keeps the route big enough to read with a thin top margin.
    // The sheet's top and the map credit cover the last ~42 px of the Plan strip, so the bottom margin clears a disc above them.
    const short = map.getSize().y < 180;
    // Whole zoom steps double the scale, so the route could end up half the size that fits: this fit may stop in between.
    const snap = map.options.zoomSnap;
    map.options.zoomSnap = 0.25;
    map.fitBounds(
      [[b.south, b.west], [b.north, b.east]],
      short ? { paddingTopLeft: [64, 18], paddingBottomRight: [64, 57] } : { paddingTopLeft: [64, 30], paddingBottomRight: [64, 60] },
    );
    map.options.zoomSnap = snap;
  }, [map, path]);
  return null;
}

function PositionFollower({
  currentPosition,
  followPosition = false,
  onLayers,
  mapFull,
  onMapFull,
  routeGeometry,
  walkedGeometry,
  hudInset = false,
  isPhone = false,
  lang = "en",
}: {
  currentPosition?: Coordinates;
  followPosition?: boolean;
  onLayers?: () => void;
  mapFull?: boolean;
  onMapFull?: (on: boolean) => void;
  routeGeometry?: Coordinates[];
  walkedGeometry?: Coordinates[];
  hudInset?: boolean;
  isPhone?: boolean;
  lang?: "he" | "en";
}) {
  const map = useMap();
  // The walker dragged the map: stop pulling it back for a while (or until they tap "re-centre").
  // The "whole route" glyph holds it off for a minute instead (`held`), and a second tap hands it back.
  const { paused, held, pause, scheduleResume, hold, resume } = useFollowPause();

  useEffect(() => {
    map.on("dragstart", pause);
    map.on("dragend", scheduleResume);
    return () => {
      map.off("dragstart", pause);
      map.off("dragend", scheduleResume);
    };
  }, [map, pause, scheduleResume]);

  // The map runs under the walk sheet (its height is --hud-h), so "centred" means the middle of the part that shows.
  const centreOn = useCallback(
    (at: Coordinates, minZoom = 0) => {
      const covered = hudInset ? Number.parseFloat(getComputedStyle(map.getContainer()).getPropertyValue("--hud-h")) || 0 : 0;
      const z = Math.max(map.getZoom(), minZoom);
      const target = map.unproject(map.project([at.lat, at.lng], z).add([0, covered / 2]), z);
      if (z !== map.getZoom()) map.setView(target, z);
      else map.panTo(target);
    },
    [hudInset, map],
  );

  // Following starts (a walk begins): come in to street level once, so walking visibly moves the map.
  const zoomedForFollow = useRef(false);
  useEffect(() => {
    if (!followPosition) {
      zoomedForFollow.current = false;
      return;
    }
    if (!currentPosition || zoomedForFollow.current) return;
    zoomedForFollow.current = true;
    centreOn(currentPosition, WALK_FOLLOW_ZOOM);
  }, [centreOn, currentPosition, followPosition]);

  useEffect(() => {
    if (!followPosition || !currentPosition || paused) {
      return;
    }

    centreOn(currentPosition);
  }, [centreOn, currentPosition, followPosition, paused]);

  // The sheet changed the visible map height: show the walker and the next stretch of route, not just the centre.
  useHudReaim(map.getContainer(), followPosition, () => {
    if (!currentPosition || paused || held) return;
    const bounds = aheadBounds(routeGeometry, currentPosition);
    if (!bounds) return;
    const pad = fitPadding(hudInset, isPhone);
    const sheetPx = hudInset ? Number.parseFloat(getComputedStyle(map.getContainer()).getPropertyValue("--hud-h")) || 0 : 0;
    map.fitBounds([[bounds.south, bounds.west], [bounds.north, bounds.east]], {
      paddingTopLeft: [pad.left, pad.top],
      paddingBottomRight: [pad.right, pad.bottom + sheetPx],
      maxZoom: Math.min(REAIM_MAX_ZOOM, map.getZoom()),
    });
  });
  const recentre = () => {
    resume();
    if (!currentPosition) return;
    centreOn(currentPosition, WALK_FOLLOW_ZOOM);
  };
  const fitWholeRoute = () => {
    if (held) return recentre();
    const bounds = overviewBounds(routeGeometry, walkedGeometry, currentPosition);
    if (!bounds) return;
    hold();
    const pad = fitPadding(hudInset, isPhone);
    // Leaflet's map runs under the walk sheet (the sheet publishes its height as --hud-h), so the route must fit above it.
    const sheetPx = hudInset ? Number.parseFloat(getComputedStyle(map.getContainer()).getPropertyValue("--hud-h")) || 0 : 0;
    map.fitBounds([[bounds.south, bounds.west], [bounds.north, bounds.east]], {
      paddingTopLeft: [pad.left, pad.top],
      paddingBottomRight: [pad.right, pad.bottom + sheetPx],
    });
  };

  const getZoom = useCallback(() => map.getZoom(), [map]);
  return (
    <>
      <GpsDebugLine getZoom={getZoom} follow={followPosition && !paused} />
      <MapGlyphs
        showFollow={followPosition}
        following={!paused}
        onFollow={recentre}
        onFitRoute={followPosition && (routeGeometry?.length ?? 0) > 1 ? fitWholeRoute : undefined}
        fitting={held}
        onLayers={onLayers}
        mapFull={mapFull}
        onMapFull={onMapFull}
        lang={lang}
      />
    </>
  );
}

export default function MapView({
  waypoints,
  routeGeometry,
  walkedGeometry,
  center,
  focusTick,
  zoom,
  onMapClick,
  currentPosition,
  currentAccuracyM,
  currentHeadingDeg,
  headingStore,
  followPosition,
  previewPlaces,
  pinnedIds,
  onTogglePin,
  onRemoveStop,
  visitedIds,
  hudInset = false,
  onOpenDetails,
  mapFull,
  onMapFull,
  callouts,
  onCalloutSelect,
  previewRoutes,
  extraAttribution,
  onAddToWalk,
  addedIds,
  fitPath,
  lang,
  focusStop,
  onStopPopupClose,
}: MapViewProps) {
  const isPhone = useIsPhone();
  const theme = useResolvedTheme();
  // ESA WorldCover (CC BY 4.0) is credited whenever a satellite find is on the map.
  const credits = [
    ...(callouts?.some((a) => a.place.verification === "detected")
      ? [WORLDCOVER_ATTRIBUTION]
      : []),
    ...(extraAttribution ?? []),
  ];
  return (
    <div className={hudInset ? "walk-hud absolute inset-0" : "absolute inset-0"}>
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={zoom}
        className="h-full w-full"
        style={{ height: "100%", width: "100%" }}
        attributionControl={false}
        zoomControl={!isPhone}
      >
      {/* No "Leaflet" prefix (optional); the OpenStreetMap credit itself is a licence requirement and stays. */}
      <AttributionControl prefix={false} />
      {/* Our own painted map, unless a deployment names a tile provider of its own. */}
      {getTileUrl() === DEFAULT_TILE_URL ? (
        <PaintedTiles theme={theme === "dark" ? "dark" : "light"} lang={lang === "en" ? "en" : "he"} stops={waypoints.map((w) => w.coordinates)} />
      ) : (
        <TileLayer attribution={getTileAttribution()} url={getTileUrl()} />
      )}
      <ExtraAttribution texts={credits} />
      <MapViewport center={center} zoom={zoom} focusTick={focusTick} />
      <MapSizeInvalidator />
      <FitPath path={fitPath} />
      <PositionFollower
        currentPosition={currentPosition}
        followPosition={followPosition}
        onLayers={onOpenDetails}
        mapFull={mapFull}
        onMapFull={onMapFull}
        routeGeometry={routeGeometry}
        walkedGeometry={walkedGeometry}
        hudInset={hudInset}
        isPhone={isPhone}
        lang={lang}
      />
      <MapMarkers
        waypoints={waypoints}
        pinnedIds={pinnedIds}
        onTogglePin={onTogglePin}
        onRemoveStop={onRemoveStop}
        visitedIds={visitedIds}
        lang={lang}
        focusStop={focusStop}
        onPopupClose={onStopPopupClose}
      />
      <PreviewMarkers places={previewPlaces ?? []} />
      <RecommendedLayer onAddToWalk={onAddToWalk} addedIds={addedIds} />
      {currentPosition ? <CurrentPositionMarker position={currentPosition} accuracyM={currentAccuracyM} headingDeg={currentHeadingDeg} headingStore={headingStore} /> : null}
      {walkedGeometry && walkedGeometry.length > 1 ? (
        <Polyline
          positions={walkedGeometry.map((p) => [p.lat, p.lng])}
          pathOptions={walkedTrail(theme === "dark" ? "dark" : "light").core}
        />
      ) : null}
      <RoutePolyline geometry={routeGeometry} />
      {previewRoutes && previewRoutes.length > 0 ? (
        <OptionPreviewLines routes={previewRoutes} />
      ) : null}
      {callouts && onCalloutSelect ? (
        <PoiCallouts announcements={callouts} onSelect={onCalloutSelect} />
      ) : null}
      <MapClickHandler onMapClick={onMapClick} />
      </MapContainer>
    </div>
  );
}
