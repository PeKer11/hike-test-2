"use client";

import { useMemo } from "react";

/**
 * The route shape drawn small (design `miniRoute` / `mapMini40`): the line in orange on the tile colour, a cream start
 * dot and an orange end dot. Built from the walk's own points, so it needs no map and no tiles.
 */
export function MiniRoute({ geometry, className = "" }: { geometry?: readonly { lat: number; lng: number }[] | null; className?: string }) {
  const shape = useMemo(() => {
    if (!geometry || geometry.length < 2) return null;
    const lat0 = geometry.reduce((n, p) => n + p.lat, 0) / geometry.length;
    const k = Math.cos((lat0 * Math.PI) / 180);
    const step = Math.max(1, Math.floor(geometry.length / 90));
    const pts = geometry.filter((_, i) => i % step === 0 || i === geometry.length - 1).map((p) => [p.lng * k, -p.lat] as const);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const w = Math.max(...xs) - x0;
    const h = Math.max(...ys) - y0;
    const z = Math.min(72 / (w || 1e-9), 51 / (h || 1e-9));
    const out = pts.map(([a, b]) => [46 + (a - x0 - w / 2) * z, 32 + (b - y0 - h / 2) * z] as const);
    return out;
  }, [geometry]);
  return (
    <svg className={`r58-mini ${className}`} viewBox="0 0 92 64" fill="none" aria-hidden>
      {shape ? (
        <>
          <polyline points={shape.map((v) => `${v[0].toFixed(1)},${v[1].toFixed(1)}`).join(" ")} stroke="var(--trail)" strokeLinejoin="round" strokeLinecap="round" strokeWidth={3.4} />
          {[shape[0], shape[shape.length - 1]].map(([a, b], i) => (
            <circle key={i} cx={a} cy={b} r={4.2} fill={i ? "var(--orange)" : "var(--card)"} stroke="var(--ink)" strokeWidth={2} />
          ))}
        </>
      ) : null}
    </svg>
  );
}
