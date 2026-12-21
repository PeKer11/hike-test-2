"use client";

import { Pane, Polyline } from "react-leaflet";

import { useResolvedTheme } from "@/lib/theme/useResolvedTheme";
import { routeColors } from "@/lib/map/route-colors";
import { RouteArrows } from "@/components/map/RouteArrows";
import type { Coordinates } from "@/lib/types";

interface RoutePolylineProps {
  geometry: Coordinates[];
}

export function RoutePolyline({ geometry }: RoutePolylineProps) {
  const colors = routeColors(useResolvedTheme() === "dark" ? "dark" : "light");
  if (geometry.length < 2) {
    return null;
  }

  const positions = geometry.map((point): [number, number] => [point.lat, point.lng]);
  return (
    <>
      {/* Own pane above the default overlay pane (400), so the route always draws over the walked trail, whichever was added last. */}
      <Pane name="remaining-route" style={{ zIndex: 410 }}>
        <Polyline pane="remaining-route" positions={positions} pathOptions={{ color: colors.casing, weight: 9, opacity: 0.9 }} />
        <Polyline pane="remaining-route" positions={positions} pathOptions={{ color: colors.route, weight: 5, opacity: 0.95 }} />
      </Pane>
      {/* A pane of their own: inside the line's pane the arrows end up under the line. */}
      <Pane name="route-arrows" style={{ zIndex: 420 }}>
        <RouteArrows geometry={geometry} color={colors.route} />
      </Pane>
    </>
  );
}
