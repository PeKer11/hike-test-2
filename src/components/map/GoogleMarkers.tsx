"use client";

import { AdvancedMarker, InfoWindow, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState } from "react";

import { DistanceFromYou } from "@/components/map/DistanceFromYou";
import { canRemoveStop, pinHint, removeStopLabel } from "@/components/map/pin-hint";
import { isGpsDebugOn } from "@/lib/geo/gps-debug";
import { calloutHtml } from "@/components/map/PoiCallouts";
import { pinHtml, START_SIZE, startHtml, endMarkers } from "@/components/map/pins";
import { HALO_FILL_OPACITY, HALO_MIN_ACCURACY_M, HALO_STROKE_OPACITY, WalkerMarkerShape, WALKER_COLOR } from "@/components/map/WalkerMarker";
import type { Attraction, Coordinates, Waypoint } from "@/lib/types";
import type { HeadingStore } from "@/lib/walk/heading-store";
import type { Announcement } from "@/lib/walk/poi-announcer";

const OFFSET = { width: 0, height: -48 } as const;
const PIN_NAME = "absolute start-full top-1/2 ms-0.5 w-max -translate-y-1/2 text-[15px] font-bold leading-tight text-[#123433]";
const PIN_NAME_STYLE = { textShadow: "0 0 3px #FFFAF0, 0 0 3px #FFFAF0, 0 0 6px #FFFAF0" } as const;

/** Numbered stops: tap toggles the pin (when allowed) and opens the same info the Leaflet popup showed. */
export function GoogleStopMarkers({
  waypoints,
  pinnedIds = [],
  onTogglePin,
  onRemoveStop,
  visitedIds,
  nextStopId,
  lang = "en",
  finishStopId,
  focusStop,
  onPopupClose,
}: {
  /** The walk ends at this stop: its pin carries the flag. */
  finishStopId?: string;
  waypoints: Waypoint[];
  pinnedIds?: string[];
  onTogglePin?: (waypointId: string) => void;
  /** Present: the stop's info window offers "Remove from walk" (not for the finish or a visited stop). */
  onRemoveStop?: (waypointId: string) => void;
  visitedIds?: string[];
  /** Walking: only this stop shows its name (null = none). Undefined = every stop is labelled. */
  nextStopId?: string | null;
  lang?: string;
  /** Pan to this stop and open its info window (a new `seq` repeats it). */
  focusStop?: { id: string; seq: number } | null;
  /** A stop's info window closed. */
  onPopupClose?: (waypointId: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = waypoints.find((w) => w.id === openId);
  const openIndex = open ? waypoints.indexOf(open) : -1;
  const map = useMap();
  useEffect(() => {
    if (!focusStop || !map) return;
    const target = waypoints.find((w) => w.id === focusStop.id);
    if (!target) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) map.setCenter(target.coordinates);
    else map.panTo(target.coordinates);
    setOpenId(target.id);
    // Only a new request moves the map; the stops list changing underneath must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusStop, map]);

  return (
    <>
      {waypoints.map((waypoint, index) => {
        const label = waypoint.destination ? "" : String(index + 1);
        return (
          <AdvancedMarker
            key={waypoint.id}
            position={waypoint.coordinates}
            // Stops and the chat's places stay above the top-rated pins (300).
            zIndex={350}
            anchorLeft="-50%"
            anchorTop="-50%"
            onClick={() => {
              onTogglePin?.(waypoint.id);
              setOpenId(waypoint.id);
            }}
          >
            {/* The name is out of the flow, so the marker's anchor stays the disc's own centre. */}
            <div className="relative" data-testid="map-stop-marker">
              <span className="block" dangerouslySetInnerHTML={{ __html: pinHtml({ label, pinned: pinnedIds.includes(waypoint.id), next: nextStopId === waypoint.id, visited: visitedIds?.includes(waypoint.id) === true, finish: finishStopId === waypoint.id || waypoint.destination === true }) }} />
              {nextStopId === undefined ? (
                <span dir="auto" className={PIN_NAME} style={PIN_NAME_STYLE}>
                  {waypoint.name.replace(/^\d+\.\s*/, "")}
                </span>
              ) : nextStopId === waypoint.id ? (
                <span dir="auto" className={`${PIN_NAME} max-w-[18ch]`} style={PIN_NAME_STYLE}>
                  {waypoint.name.replace(/^\d+\.\s*/, "")}
                </span>
              ) : null}
            </div>
          </AdvancedMarker>
        );
      })}
      {open ? (
        <InfoWindow position={open.coordinates} pixelOffset={[OFFSET.width, OFFSET.height]} onCloseClick={() => { setOpenId(null); onPopupClose?.(open.id); }}>
          <div className="space-y-1">
            <div className="text-sm font-semibold">{open.name}</div>
            <DistanceFromYou at={open.coordinates} />
            {onTogglePin ? (
              <div data-testid="pin-hint" className="text-[13px] text-amber-700">
                {pinHint(lang, pinnedIds.includes(open.id))}
              </div>
            ) : null}
            {onRemoveStop && canRemoveStop(open, visitedIds, finishStopId) ? (
              <button
                type="button"
                data-testid="remove-stop"
                className="rounded border border-charcoal/30 px-2 py-1 text-[13px] font-semibold"
                onClick={() => {
                  setOpenId(null);
                  onRemoveStop(open.id);
                }}
              >
                {removeStopLabel(lang)}
              </button>
            ) : null}
            {isGpsDebugOn() ? (
              <div className="text-[13px] text-charcoal/80">
                {open.coordinates.lat.toFixed(5)}, {open.coordinates.lng.toFixed(5)}
              </div>
            ) : null}
            <span className="sr-only">{openIndex + 1}</span>
          </div>
        </InfoWindow>
      ) : null}
    </>
  );
}

/** Where the walk starts and ends, under the stops and the walker. */
export function GoogleEndMarkers({ ends }: { ends: ReturnType<typeof endMarkers> }) {
  return (
    <>
      {ends.start ? (
        <AdvancedMarker position={ends.start} zIndex={320} anchorLeft="-50%" anchorTop="-50%">
          <span style={{ display: "block", width: START_SIZE, height: START_SIZE }} dangerouslySetInnerHTML={{ __html: startHtml() }} />
        </AdvancedMarker>
      ) : null}
      {ends.finish ? (
        <AdvancedMarker position={ends.finish} zIndex={345} anchorLeft="-50%" anchorTop="-50%">
          <span className="block" dangerouslySetInnerHTML={{ __html: pinHtml({ finish: true }) }} />
        </AdvancedMarker>
      ) : null}
    </>
  );
}

/** Amber candidate stops, not yet in a walk. */
export function GooglePreviewMarkers({ places }: { places: Attraction[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = places.find((p) => p.id === openId);
  return (
    <>
      {places.map((place) => (
        <AdvancedMarker key={place.id} position={place.coordinates} zIndex={340} onClick={() => setOpenId(place.id)}>
          <span style={{ display: "block", width: 18, height: 18, borderRadius: 9999, background: "#f59e0b", border: "2px solid white", boxShadow: "0 0 0 3px rgba(245,158,11,0.35)" }} />
        </AdvancedMarker>
      ))}
      {open ? (
        <InfoWindow position={open.coordinates} pixelOffset={[0, -12]} onCloseClick={() => setOpenId(null)}>
          <div className="space-y-1">
            <div className="text-sm font-semibold">{open.name}</div>
            <DistanceFromYou at={open.coordinates} />
            <div className="text-[13px] text-amber-700">Candidate stop — not in your walk yet</div>
            <div className="text-[13px] text-charcoal/80">
              {open.coordinates.lat.toFixed(5)}, {open.coordinates.lng.toFixed(5)}
            </div>
          </div>
        </InfoWindow>
      ) : null}
    </>
  );
}

export function GoogleCurrentPosition({ position, accuracyM, headingDeg, headingStore }: { position: Coordinates; accuracyM?: number; headingDeg?: number | null; headingStore?: HeadingStore }) {
  const map = useMap();
  const maps = useMapsLibrary("maps");
  // A soft halo as wide as the fix is uncertain, so a coarse first fix reads as "somewhere around here". Built once
  // and then moved: a new Circle per fix (a second apart) is a flicker and a leak of map overlays.
  const wantHalo = !!accuracyM && accuracyM > HALO_MIN_ACCURACY_M;
  const haloRef = useRef<google.maps.Circle | null>(null);
  useEffect(() => {
    if (!map || !maps || !wantHalo) return;
    const halo = new maps.Circle({
      map,
      center: position,
      radius: accuracyM,
      clickable: false,
      strokeColor: WALKER_COLOR,
      strokeOpacity: HALO_STROKE_OPACITY,
      strokeWeight: 1,
      fillColor: WALKER_COLOR,
      fillOpacity: HALO_FILL_OPACITY,
      zIndex: 400,
    });
    haloRef.current = halo;
    return () => {
      halo.setMap(null);
      haloRef.current = null;
    };
    // The position and radius are applied by the effect below, so they are deliberately not dependencies here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, maps, wantHalo]);
  useEffect(() => {
    haloRef.current?.setCenter(position);
    if (accuracyM) haloRef.current?.setRadius(accuracyM);
  }, [position, accuracyM]);
  return (
    // Centred on the fix: an AdvancedMarker's default anchor is the bottom middle of its content, which would hang the
    // dot half a box above where the walker is.
    <AdvancedMarker position={position} zIndex={500} anchorLeft="-50%" anchorTop="-50%">
      <WalkerMarkerShape headingDeg={headingDeg} headingStore={headingStore} />
    </AdvancedMarker>
  );
}

/** The (at most two) places the walker is being told about; tapping opens the visit sheet. */
export function GoogleCallouts({ announcements, onSelect }: { announcements: Announcement[]; onSelect: (a: Announcement) => void }) {
  return (
    <>
      {announcements.map((a) => (
        <AdvancedMarker key={a.place.id} position={a.place.coordinates} zIndex={800} onClick={() => onSelect(a)}>
          {/* calloutHtml escapes every place name; it is the same string the Leaflet divIcon used. */}
          <div style={{ transform: "translateY(-8px)" }} dangerouslySetInnerHTML={{ __html: calloutHtml(a) }} />
        </AdvancedMarker>
      ))}
    </>
  );
}
