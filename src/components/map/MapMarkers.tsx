"use client";

import L from "leaflet";
import { Marker, Popup, Tooltip } from "react-leaflet";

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
}

function createMarkerIcon(label: string, pinned: boolean, finish: boolean) {
  const { w, h } = pinSize(false);
  return L.divIcon({
    className: "custom-map-marker",
    html: pinHtml({ label, pinned, finish }),
    iconSize: [w, h],
    iconAnchor: [w / 2, h],
  });
}

export function MapMarkers({
  waypoints,
  pinnedIds = [],
  onTogglePin,
  onRemoveStop,
  visitedIds,
  lang = "en",
}: MapMarkersProps) {
  return (
    <>
      {waypoints.map((waypoint, index) => {
        const label = waypoint.destination ? "" : String(index + 1); // order of visit; the destination has a flag instead
        const isPinned = pinnedIds.includes(waypoint.id);

        return (
          <Marker
            key={waypoint.id}
            position={[waypoint.coordinates.lat, waypoint.coordinates.lng]}
            icon={createMarkerIcon(label, isPinned, waypoint.destination === true)}
            // The popup still opens on the same tap, and that is deliberate:
            // a divIcon has nowhere to put a label, so the popup is the only
            // place the map can say out loud which way the pin just went.
            eventHandlers={
              onTogglePin
                ? { click: () => onTogglePin(waypoint.id) }
                : undefined
            }
          >
            {/* Always-on label beside the marker: "E – <place name>". */}
            <Tooltip permanent direction="right" offset={[18, -28]} opacity={0.95}>
              <span dir="auto" className="text-[13px] font-semibold">
                {label ? `${label} – ` : ""}{waypoint.name}
              </span>
            </Tooltip>
            <Popup>
              <div className="space-y-1">
                <div className="text-sm font-semibold">{waypoint.name}</div>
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
    </>
  );
}
