"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import { Marker, Popup, Tooltip, useMap } from "react-leaflet";

import { DistanceFromYou } from "@/components/map/DistanceFromYou";
import { canRemoveStop, pinHint, removeStopLabel } from "@/components/map/pin-hint";
import { isGpsDebugOn } from "@/lib/geo/gps-debug";
import type { Waypoint } from "@/lib/types";
import { pinHtml, pinSize } from "@/components/map/pins";

interface MapMarkersProps {
  waypoints: Waypoint[];
  /**
   * Stops the walker has pinned. Same array the list view's pin toggle reads,
   * so a stop pinned in one surface is drawn pinned in the other.
   */
  pinnedIds?: string[];
  /**
   * Absent whenever the markers on screen are not a walk's stops — a manually
   * drawn waypoint has an id no pin means anything against. Present, and a tap
   * on a marker toggles that stop's pin.
   */
  onTogglePin?: (waypointId: string) => void;
  /** Present: the popup offers "Remove from walk" (not for the finish or a visited stop). */
  onRemoveStop?: (waypointId: string) => void;
  visitedIds?: string[];
  /** The walker's language for the pin hint; English when absent. */
  lang?: string;
  /** Pan to this stop and open its popup (a new `seq` repeats it). */
  focusStop?: StopFocus | null;
  /** A stop's popup closed. */
  onPopupClose?: (waypointId: string) => void;
}

/** A request to show one stop: the map pans to it (keeping its zoom) and opens the stop's own popup. */
export interface StopFocus {
  id: string;
  seq: number;
}

const RIGHT = { direction: "right" as const, offset: [18, 0] as [number, number] };
const LEFT = { direction: "left" as const, offset: [-18, 0] as [number, number] };

function createMarkerIcon(label: string, pinned: boolean, finish: boolean, next: boolean, visited: boolean) {
  const { w, h } = pinSize(false);
  return L.divIcon({
    className: "custom-map-marker",
    html: pinHtml({ label, pinned, finish, next, visited }),
    iconSize: [w, h],
    iconAnchor: [w / 2, h / 2],
  });
}

/** Pans the map to the focused stop (keeping the zoom) and opens that stop's own popup. */
function StopFocuser({ focus, markers }: { focus: StopFocus; markers: { current: Map<string, L.Marker> } }) {
  const map = useMap();
  useEffect(() => {
    const marker = markers.current.get(focus.id);
    if (!marker) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.panTo(marker.getLatLng(), { animate: !reduce });
    marker.openPopup();
  }, [focus, map, markers]);
  return null;
}

export function MapMarkers({
  waypoints,
  pinnedIds = [],
  onTogglePin,
  onRemoveStop,
  visitedIds,
  lang = "en",
  focusStop,
  onPopupClose,
}: MapMarkersProps) {
  const markers = useRef(new Map<string, L.Marker>());
  // The next stop is known only from the stops already passed: no walk, no orange disc (no new data path).
  const nextId = visitedIds && visitedIds.length > 0 ? waypoints.find((w) => !visitedIds.includes(w.id))?.id : undefined;
  // Names sit on the outer side of their stop, so they stay off the line and off each other.
  const middle = waypoints.reduce((sum, w) => sum + w.coordinates.lng, 0) / (waypoints.length || 1);
  return (
    <>
      {waypoints.map((waypoint, index) => {
        const label = waypoint.destination ? "" : String(index + 1); // order of visit; the destination has a flag instead
        const isPinned = pinnedIds.includes(waypoint.id);

        return (
          <Marker
            key={waypoint.id}
            position={[waypoint.coordinates.lat, waypoint.coordinates.lng]}
            icon={createMarkerIcon(label, isPinned, waypoint.destination === true, nextId === waypoint.id, visitedIds?.includes(waypoint.id) === true)}
            ref={(m) => {
              if (m) markers.current.set(waypoint.id, m);
              else markers.current.delete(waypoint.id);
            }}
            // The popup still opens on the same tap, and that is deliberate:
            // a divIcon has nowhere to put a label, so the popup is the only
            // place the map can say out loud which way the pin just went.
            eventHandlers={{
              ...(onTogglePin ? { click: () => onTogglePin(waypoint.id) } : {}),
              ...(onPopupClose ? { popupclose: () => onPopupClose(waypoint.id) } : {}),
            }}
          >
            {/* Always-on label beside the disc: just the name, bold, no box. */}
            <Tooltip permanent {...(waypoint.coordinates.lng < middle ? LEFT : RIGHT)} opacity={1} className="tk-stop-name">
              <span dir="auto" className="text-[15px] font-bold">
                {waypoint.name.replace(/^\d+\.\s*/, "")}
              </span>
            </Tooltip>
            <Popup>
              <div className="space-y-1">
                <div className="text-sm font-semibold">{waypoint.name}</div>
                <DistanceFromYou at={waypoint.coordinates} />
                {onTogglePin && (
                  <div data-testid="pin-hint" className="text-[13px] text-amber-700">
                    {pinHint(lang, isPinned)}
                  </div>
                )}
                {onRemoveStop && canRemoveStop(waypoint, visitedIds) && (
                  <button
                    type="button"
                    data-testid="remove-stop"
                    className="rounded border border-charcoal/30 px-2 py-1 text-[13px] font-semibold"
                    onClick={() => onRemoveStop(waypoint.id)}
                  >
                    {removeStopLabel(lang)}
                  </button>
                )}
                {isGpsDebugOn() && (
                  <div className="text-[13px] text-charcoal/80">
                    {waypoint.coordinates.lat.toFixed(5)}, {waypoint.coordinates.lng.toFixed(5)}
                  </div>
                )}
              </div>
            </Popup>
          </Marker>
        );
      })}
      {/* After the markers: its effect must run once they are on the map, or openPopup does nothing. */}
      {focusStop ? <StopFocuser focus={focusStop} markers={markers} /> : null}
    </>
  );
}
