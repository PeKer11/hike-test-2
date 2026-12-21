"use client";

import L from "leaflet";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { Marker, useMap } from "react-leaflet";

import type { Coordinates } from "@/lib/types";

const M_PER_DEG = 111_320;
/** Never closer than this on screen: an 18 px arrow and clear line between two of them. */
const MIN_PX = 56;

function arrowIcon(bearingDeg: number, color: string) {
  return L.divIcon({
    className: "",
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    // White arrow, route-coloured stroke, and a cream outline under it so it reads on any map (design arrows43).
    html: `<svg width="18" height="18" viewBox="-2 -2 18 18" style="transform:rotate(${bearingDeg}deg);display:block;overflow:visible"><path d="M7 1 L12 12 L7 9.5 L2 12 Z" fill="#FFFAF0" stroke="#FFFAF0" stroke-width="3.8" stroke-linejoin="round"/><path d="M7 1 L12 12 L7 9.5 L2 12 Z" fill="#fff" stroke="${color}" stroke-width="1.75" stroke-linejoin="round"/></svg>`,
  });
}

/** Small white arrows along a route so a loop reads as going one way. */
export function RouteArrows({ geometry, color }: { geometry: Coordinates[]; color: string }) {
  const map = useMap();
  // Read from the map itself, so a zoom set while this is mounting (the walk's first fit) is not missed.
  const onZoom = useCallback((changed: () => void) => {
    map.on("zoomend", changed);
    return () => void map.off("zoomend", changed);
  }, [map]);
  const zoom = useSyncExternalStore(onZoom, () => map.getZoom());
  const arrows = useMemo(() => {
    if (geometry.length < 2) return [];
    const cosLat = Math.cos((geometry[0].lat * Math.PI) / 180);
    const dist = (a: Coordinates, b: Coordinates) =>
      Math.hypot((b.lat - a.lat) * M_PER_DEG, (b.lng - a.lng) * M_PER_DEG * cosLat);
    let total = 0;
    for (let i = 1; i < geometry.length; i++) total += dist(geometry[i - 1], geometry[i]);
    const metresPerPx = (156_543 * cosLat) / 2 ** zoom;
    const spacing = Math.max(120, total / 40, MIN_PX * metresPerPx);
    const out: { pos: [number, number]; bearing: number }[] = [];
    let next = spacing / 2;
    let walked = 0;
    for (let i = 1; i < geometry.length; i++) {
      const a = geometry[i - 1];
      const b = geometry[i];
      const seg = dist(a, b);
      while (seg > 0 && walked + seg >= next) {
        const t = (next - walked) / seg;
        const dx = (b.lng - a.lng) * cosLat;
        const dy = b.lat - a.lat;
        out.push({
          pos: [a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t],
          bearing: (Math.atan2(dx, dy) * 180) / Math.PI,
        });
        next += spacing;
      }
      walked += seg;
    }
    return out;
  }, [geometry, zoom]);

  return (
    <>
      {arrows.map((a, i) => (
        <Marker key={i} position={a.pos} icon={arrowIcon(a.bearing, color)} interactive={false} keyboard={false} />
      ))}
    </>
  );
}
