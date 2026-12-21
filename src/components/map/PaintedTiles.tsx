"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";

import { labelsFor, paintLabels, type MapLabel } from "@/lib/map/paint-labels";
import { MAP_PAINT, paintBase, type MapFrame } from "@/lib/map/paint-map";
import type { MapTheme } from "@/lib/map/route-colors";

const TILE = 512;
const PANE = "painted";
const CREDIT =
  '&copy; <a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

/** The base map in the design's colours, painted from OpenStreetMap vector tiles, with a few quiet names over it. */
export function PaintedTiles({ theme, lang, stops }: { theme: MapTheme; lang: "he" | "en"; /** The walk's stops: the map's own names keep off their discs. */ stops?: { lat: number; lng: number }[] }) {
  const map = useMap();
  const stopsRef = useRef(stops);
  const redrawRef = useRef<(() => void) | null>(null);
  const stopsKey = stops?.map((s) => `${s.lat},${s.lng}`).join(";") ?? "";
  useEffect(() => {
    stopsRef.current = stops;
    redrawRef.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says when the stops changed; the array is new every render
  }, [stopsKey]);

  useEffect(() => {
    // Its own pane: the night rule in globals.css inverts Leaflet's tile pane, and these tiles already have night colours.
    if (!map.getPane(PANE)) map.createPane(PANE).style.zIndex = "200";
    const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 2));
    const Painted = L.GridLayer.extend({
      createTile(coords: L.Coords, done: L.DoneCallback) {
        const el = document.createElement("canvas");
        el.width = el.height = TILE * dpr;
        const g = el.getContext("2d");
        if (!g) return el;
        g.scale(dpr, dpr);
        const world = 256 * 2 ** coords.z;
        const lat = map.unproject([coords.x * TILE, (coords.y + 0.5) * TILE], coords.z).lat;
        const frame: MapFrame = { width: TILE, height: TILE, world, left: coords.x * TILE, top: coords.y * TILE, lat };
        void paintBase(g, frame, theme).then((ok) => done(ok ? undefined : new Error("map tiles unavailable"), el));
        return el;
      },
    }) as unknown as new (options: L.GridLayerOptions) => L.GridLayer;
    const layer = new Painted({ tileSize: TILE, pane: PANE, attribution: CREDIT, maxZoom: 19, minZoom: 2, keepBuffer: 1 });
    // If the vector tiles cannot be had at all, the plain OpenStreetMap pictures are better than an empty map.
    let drawn = 0;
    let failed = 0;
    let plain: L.TileLayer | null = null;
    layer.on("tileload", () => drawn++);
    layer.on("tileerror", () => {
      if (++failed < 3 || drawn > 0 || plain) return;
      plain = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      map.removeLayer(layer);
    });
    const box = map.getContainer();
    const before = box.style.background;
    box.style.background = MAP_PAINT[theme].land;
    layer.addTo(map);

    const names = document.createElement("canvas");
    names.setAttribute("aria-hidden", "true");
    names.style.cssText = "position:absolute;pointer-events:none;";
    map.getPane(PANE)!.appendChild(names);
    names.style.zIndex = "2";
    let turn = 0;
    const draw = async () => {
      const mine = ++turn;
      const size = map.getSize();
      if (!size.x || !size.y) return;
      const zoom = map.getZoom();
      const from = map.getPixelBounds().min!;
      const frame: MapFrame = { width: size.x, height: size.y, world: 256 * 2 ** zoom, left: from.x, top: from.y, lat: map.getCenter().lat };
      let labels: MapLabel[];
      try {
        labels = await labelsFor(frame, lang);
      } catch {
        return;
      }
      if (mine !== turn) return;
      names.width = size.x * dpr;
      names.height = size.y * dpr;
      names.style.width = `${size.x}px`;
      names.style.height = `${size.y}px`;
      const g = names.getContext("2d");
      if (!g) return;
      g.scale(dpr, dpr);
      paintLabels(g, labels, frame, theme, getComputedStyle(box).fontFamily, stopsRef.current?.map((s) => map.latLngToContainerPoint([s.lat, s.lng])));
      L.DomUtil.setPosition(names, map.containerPointToLayerPoint([0, 0]));
      names.style.opacity = "1";
    };
    const hide = () => {
      turn++;
      names.style.opacity = "0";
    };
    const redraw = () => void draw();
    redrawRef.current = redraw;
    map.on("moveend zoomend resize", redraw);
    map.on("zoomstart", hide);
    redraw();
    return () => {
      turn++;
      redrawRef.current = null;
      map.off("moveend zoomend resize", redraw);
      map.off("zoomstart", hide);
      names.remove();
      map.removeLayer(layer);
      if (plain) map.removeLayer(plain);
      box.style.background = before;
    };
  }, [map, theme, lang]);

  return null;
}
