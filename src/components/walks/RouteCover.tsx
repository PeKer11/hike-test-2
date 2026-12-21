"use client";

import { useEffect, useRef, useState } from "react";

import { arrowsOn, frameFor, MAP_PAINT, paintBase, project } from "@/lib/map/paint-map";
import { routeColors } from "@/lib/map/route-colors";
import { PAINTED_CREDIT } from "@/lib/map/vector-tiles";
import { useResolvedTheme } from "@/lib/theme/useResolvedTheme";

type Point = { lat: number; lng: number };

/** The route and its stops, as on the design's walk cards: line with an outline, small arrows, ring / dot / filled end. */
function paintRoute(g: CanvasRenderingContext2D, line: [number, number][], stops: [number, number][], dark: boolean) {
  const { route, casing } = routeColors(dark ? "dark" : "light");
  const ink = dark ? "#0B191C" : "#123433";
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = casing;
  g.lineWidth = 7;
  g.stroke();
  g.strokeStyle = route;
  g.lineWidth = 4;
  g.stroke();
  for (const a of arrowsOn(line, stops)) {
    g.save();
    g.translate(a.x, a.y);
    g.rotate(a.angle);
    g.scale(0.79, 0.79);
    g.beginPath();
    g.moveTo(0, -6);
    g.lineTo(5, 5);
    g.lineTo(0, 2.5);
    g.lineTo(-5, 5);
    g.closePath();
    g.strokeStyle = casing;
    g.lineWidth = 3.8;
    g.stroke();
    g.fillStyle = "#fff";
    g.fill();
    g.strokeStyle = route;
    g.lineWidth = 1.75;
    g.stroke();
    g.restore();
  }
  const dot = ([x, y]: [number, number], r: number, fill: string, ring: string, width: number) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = ring;
    g.lineWidth = width;
    g.stroke();
  };
  const start = line[0];
  const end = line[line.length - 1];
  const loop = Math.hypot(start[0] - end[0], start[1] - end[1]) < 11;
  for (const s of stops) if ([start, end].every((e) => Math.hypot(s[0] - e[0], s[1] - e[1]) > 11)) dot(s, 3.7, "#fff", route, 2);
  if (!loop) dot(end, 5.5, route, dark ? "#F8F5EA" : ink, 2.5);
  dot(start, 5.5, "#fff", ink, 2.5);
  if (loop) dot(start, 2.4, route, route, 0.5);
}

/** A walk's route on a real (painted) map. It loads when it comes near the screen; offline, the route stays on a plain ground. */
export function RouteCover({ geometry, stops }: { geometry: readonly Point[]; stops: readonly Point[] }) {
  const box = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dark = useResolvedTheme() === "dark";
  const [near, setNear] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [mapped, setMapped] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined" || typeof ResizeObserver === "undefined") return;
    const seen = new IntersectionObserver((rows) => rows.some((r) => r.isIntersecting) && setNear(true), { rootMargin: "300px" });
    const sized = new ResizeObserver(() => setSize((old) => (old?.w === el.clientWidth && old.h === el.clientHeight ? old : { w: el.clientWidth, h: el.clientHeight })));
    seen.observe(el);
    sized.observe(el);
    return () => {
      seen.disconnect();
      sized.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !near || !size) return;
    const frame = frameFor(geometry, size.w, size.h, { x: 26, top: 16, bottom: 24 });
    const g = el.getContext("2d");
    if (!frame || !g) return;
    let live = true;
    const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 2));
    const toPx = (p: Point): [number, number] => {
      const [x, y] = project(p);
      return [x * frame.world - frame.left, y * frame.world - frame.top];
    };
    const line: [number, number][] = [];
    geometry.forEach((p, i) => {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
      const q = toPx(p);
      const prev = line[line.length - 1];
      // Under a pixel and a half is GPS jitter at this size, not a turn.
      if (!prev || i === geometry.length - 1 || Math.hypot(q[0] - prev[0], q[1] - prev[1]) >= 1.5) line.push(q);
    });
    const marks = stops.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map(toPx);
    // Paint off screen first, so a theme change never flashes an empty card.
    const sheet = document.createElement("canvas");
    sheet.width = Math.round(size.w * dpr);
    sheet.height = Math.round(size.h * dpr);
    const s = sheet.getContext("2d");
    if (!s) return;
    s.scale(dpr, dpr);
    const show = () => {
      el.width = sheet.width;
      el.height = sheet.height;
      g.drawImage(sheet, 0, 0);
    };
    const ground = () => {
      s.fillStyle = MAP_PAINT[dark ? "dark" : "light"].land;
      s.fillRect(0, 0, size.w, size.h);
      if (line.length > 1) paintRoute(s, line, marks, dark);
      show();
    };
    if (!el.dataset.painted) ground();
    void paintBase(s, frame, dark ? "dark" : "light", 1, () => live).then((ok) => {
      if (!live) return;
      setMapped(ok);
      if (!ok) return ground();
      if (line.length > 1) paintRoute(s, line, marks, dark);
      show();
      el.dataset.painted = "1";
    });
    return () => {
      live = false;
    };
  }, [near, size, geometry, stops, dark]);

  return (
    <span ref={box} className="r58-cover">
      <canvas ref={canvas} aria-hidden />
      {mapped ? <span className="r58-covercredit" lang="en" dir="ltr">{PAINTED_CREDIT}</span> : null}
    </span>
  );
}
