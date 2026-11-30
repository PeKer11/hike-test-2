"use client";

import { AdvancedMarker, InfoWindow, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState } from "react";

import { pinHint } from "@/components/map/pin-hint";
import { isGpsDebugOn } from "@/lib/geo/gps-debug";
import { calloutHtml } from "@/components/map/PoiCallouts";
import { markerIconHtml } from "@/components/map/MapMarkers";
import { HALO_FILL_OPACITY, HALO_MIN_ACCURACY_M, HALO_STROKE_OPACITY, WalkerMarkerShape, WALKER_COLOR } from "@/components/map/WalkerMarker";
import type { Attraction, Coordinates, Waypoint } from "@/lib/types";
import type { HeadingStore } from "@/lib/walk/heading-store";
import type { Announcement } from "@/lib/walk/poi-announcer";

const OFFSET = { width: 0, height: -14 } as const;

/** Numbered stops: tap toggles the pin (when allowed) and opens the same info the Leaflet popup showed. */
export function GoogleStopMarkers({
  waypoints,
  pinnedIds = [],
  onTogglePin,
  nextStopId,
  lang = "en",
}: {
  waypoints: Waypoint[];
  pinnedIds?: string[];
  onTogglePin?: (waypointId: string) => void;
  /** Walking: only this stop shows its name (null = none). Undefined = every stop is labelled. */
  nextStopId?: string | null;
  lang?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = waypoints.find((w) => w.id === openId);
  const openIndex = open ? waypoints.indexOf(open) : -1;

  return (
    <>
      {waypoints.map((waypoint, index) => {
        const color = waypoint.isStart ? "#dc2626" : waypoint.isEnd ? "#16a34a" : "#2563eb";
        const label = String(index + 1);
        return (
          <AdvancedMarker
            key={waypoint.id}
            position={waypoint.coordinates}
            // Stops and the chat's places stay above the top-rated pins (300).
            zIndex={350}
            onClick={() => {
              onTogglePin?.(waypoint.id);
              setOpenId(waypoint.id);
            }}
          >
            <div className="flex items-center gap-1" data-testid="map-stop-marker">
              <span className="rounded-full" style={nextStopId === waypoint.id ? { boxShadow: "0 0 0 3px var(--tk-sun)" } : undefined} dangerouslySetInnerHTML={{ __html: markerIconHtml(label, color, pinnedIds.includes(waypoint.id)) }} />
              {nextStopId === undefined ? (
                <span dir="auto" className="rounded bg-paper/95 px-1 text-[13px] font-semibold shadow">
                  {label} – {waypoint.name}
                </span>
              ) : nextStopId === waypoint.id ? (
                <span dir="auto" className="max-w-[18ch] truncate rounded bg-paper/95 px-1.5 text-[13px] font-semibold shadow">
                  {waypoint.name}
                </span>
              ) : null}
            </div>
          </AdvancedMarker>
        );
      })}
      {open ? (
        <InfoWindow position={open.coordinates} pixelOffset={[OFFSET.width, OFFSET.height]} onCloseClick={() => setOpenId(null)}>
          <div className="space-y-1">
            <div className="text-sm font-semibold">{open.name}</div>
            {onTogglePin ? (
              <div data-testid="pin-hint" className="text-[13px] text-amber-700">
                {pinHint(lang, pinnedIds.includes(open.id))}
              </div>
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
