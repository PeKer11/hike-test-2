"use client";

import { useMemo } from "react";
import { R58Icon } from "@/components/ui/r58-icons";

type Point = { lat: number; lng: number };

/** Fit the whole track before simplifying. Sampling every nth GPS fix used
 * to skip corners and shrink tall routes to fit a landscape canvas. */
function thumbnail(geometry: readonly Point[]) {
  const points = geometry.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (points.length < 2) return null;
  const k = Math.cos(points[0].lat * Math.PI / 180);
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const { lat, lng } of points) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const span = Math.max((east - west) * k, north - south);
  if (!span) return null;
  const scale = 58 / span;
  const x0 = (east + west) / 2, y0 = (north + south) / 2;
  const path: { x: number; y: number }[] = [];
  for (const point of points) {
    const x = 40 + (point.lng - x0) * k * scale;
    const y = 40 + (y0 - point.lat) * scale;
    const prev = path[path.length - 1];
    // Ignore sub-pixel jitter, retaining both endpoints and the original orientation.
    if (!prev || point === points[points.length - 1] || Math.hypot(x - prev.x, y - prev.y) >= 1.25) {
      path.push({ x, y });
    }
  }
  const start = path[0], end = path[path.length - 1];
  const joined = Math.hypot(start.x - end.x, start.y - end.y) < 11;
  const line = path.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return { line, start, end, joined };
}

export function MiniRoute({ geometry, className = "" }: { geometry?: readonly Point[] | null; className?: string }) {
  const shape = useMemo(() => geometry && thumbnail(geometry), [geometry]);
  if (!shape) return <span className={`r58-mini r58-route-empty ${className}`} aria-hidden><R58Icon name="route" /></span>;
  return (
    <svg className={`r58-mini ${className}`} viewBox="0 0 80 80" fill="none" aria-hidden>
      <polyline points={shape.line} stroke="var(--trail)" strokeLinejoin="round" strokeLinecap="round" strokeWidth={3.2} />
      {shape.joined ? (
        <g>
          <circle cx={shape.start.x} cy={shape.start.y} r={6} fill="var(--card)" stroke="var(--ink)" strokeWidth={2} />
          <circle cx={shape.start.x} cy={shape.start.y} r={3.2} fill="var(--orange)" />
        </g>
      ) : (
        <>
          <circle cx={shape.start.x} cy={shape.start.y} r={4.6} fill="var(--card)" stroke="var(--ink)" strokeWidth={2} />
          <circle cx={shape.end.x} cy={shape.end.y} r={4.6} fill="var(--orange)" stroke="var(--ink)" strokeWidth={2} />
        </>
      )}
    </svg>
  );
}
