import { MAX_TILE_ZOOM, loadTile, type TileFeature, type VectorTile } from "./vector-tiles";
import type { MapTheme } from "./route-colors";

/** The round 58 map colours (design tokens --water, --land, ...). Canvas wants literal colours, so both themes are here. */
export const MAP_PAINT = {
  light: { water: "#A2D7DF", land: "#F0ECE0", block: "#E6E0D1", beach: "#FAE7BA", park: "#B6D1AD", wood: "#DCE3CE", road: "#FFFFFF", paths: "#FAF8F1", label: "#47605E", halo: "#F7F6F1" },
  dark: { water: "#183F51", land: "#29393D", block: "#304046", beach: "#58584B", park: "#284E43", wood: "#29403F", road: "#4A5D62", paths: "#3B5056", label: "#C1D2CE", halo: "#1B2A2E" },
} as const;

type Area = "park" | "wood" | "beach" | "water" | "block";
type Road = "paths" | "street" | "main" | "avenue";
export type TilePaths = { areas: Record<Area, Path2D>; roads: Record<Road, Path2D>; streams: Path2D };

// Only real parks get the park green; fields, meadows and scrub stay plain land, as on Google and Apple maps, and forest is a pale green.
// (Round 58 on the phone, 2026-12-21: around Binyamina fields and forest made a third of the map park green.)
const PARK_GRASS = new Set(["park", "garden", "golf_course", "recreation_ground", "village_green", "allotments"]);
const PARK_USE = new Set(["park", "cemetery", "pitch", "playground", "garden", "zoo", "stadium"]);

export function areaOf(layer: string, f: TileFeature): Area | null {
  if (f.type !== 3) return null;
  const cls = String(f.tags.class ?? "");
  if (layer === "water") return f.tags.brunnel === "tunnel" ? null : "water";
  if (layer === "building") return "block";
  if (layer === "landcover") return cls === "sand" ? "beach" : cls === "wood" ? "wood" : cls === "grass" && PARK_GRASS.has(String(f.tags.subclass ?? "")) ? "park" : null;
  if (layer === "landuse") return PARK_USE.has(cls) ? "park" : null;
  return null;
}

export function roadOf(f: TileFeature): Road | null {
  if (f.type !== 2) return null;
  switch (f.tags.class) {
    case "motorway":
    case "trunk":
    case "primary":
      return f.tags.ramp ? "main" : "avenue";
    case "secondary":
    case "tertiary":
      return "main";
    case "minor":
    case "service":
    case "busway":
      return "street";
    case "path":
    case "track":
    case "pier":
      return "paths";
    default:
      return null; // rail, ferry, aerialway: not something you walk on
  }
}

function trace(path: Path2D, f: TileFeature, k: number) {
  for (const part of f.parts) {
    part.forEach(([x, y], i) => (i ? path.lineTo(x * k, y * k) : path.moveTo(x * k, y * k)));
    if (f.type === 3) path.closePath();
  }
}

const built = new WeakMap<VectorTile, TilePaths>();
/** The tile as drawable paths on a 0..1 square, made once per tile. */
export function pathsOf(tile: VectorTile): TilePaths {
  const known = built.get(tile);
  if (known) return known;
  const p: TilePaths = {
    areas: { park: new Path2D(), wood: new Path2D(), beach: new Path2D(), water: new Path2D(), block: new Path2D() },
    roads: { paths: new Path2D(), street: new Path2D(), main: new Path2D(), avenue: new Path2D() },
    streams: new Path2D(),
  };
  for (const [name, layer] of Object.entries(tile)) {
    const k = 1 / layer.extent;
    for (const f of layer.features) {
      if (name === "transportation") {
        const road = roadOf(f);
        if (road) trace(p.roads[road], f, k);
      } else if (name === "waterway") {
        if (f.type === 2 && f.tags.brunnel !== "tunnel") trace(p.streams, f, k);
      } else {
        const area = areaOf(name, f);
        if (area) trace(p.areas[area], f, k);
      }
    }
  }
  built.set(tile, p);
  return p;
}

/** Ground metres a pixel covers. `world` is the width of the whole world in pixels at this scale. */
const pxPerMetre = (world: number, lat: number) => world / (40_075_016.686 * Math.cos((lat * Math.PI) / 180));

/** Line widths in px: the design's ratios while zoomed out, then the street's real width so roads do not turn into hairlines close up. */
export function roadWidths(ppm: number): Record<Road, number> {
  const s = Math.min(1.85, Math.max(0.6, ppm * 6.6));
  return { paths: Math.max(1.3 * s, 2 * ppm), street: Math.max(2.4 * s, 6 * ppm), main: Math.max(3.9 * s, 10 * ppm), avenue: Math.max(4.7 * s, 13 * ppm) };
}

export interface MapFrame {
  /** Canvas size in CSS px. */
  width: number;
  height: number;
  /** Pixel width of the whole world at this scale, and the world pixel at the canvas's top left. */
  world: number;
  left: number;
  top: number;
  lat: number;
}

/** Which tiles a frame needs: one zoom deeper than usual when the map is small, so the streets are there. */
export function tilesFor(frame: MapFrame, detail = 0): { z: number; x: number; y: number }[] {
  const z = Math.max(0, Math.min(MAX_TILE_ZOOM, Math.floor(Math.log2(frame.world / 512) + 0.001) + detail));
  const size = frame.world / 2 ** z;
  const out: { z: number; x: number; y: number }[] = [];
  for (let y = Math.floor(frame.top / size); y * size < frame.top + frame.height; y++) {
    for (let x = Math.floor(frame.left / size); x * size < frame.left + frame.width; x++) out.push({ z, x, y });
  }
  return out;
}

/** Paint the base map (no route, no labels). Resolves false when not one tile could be loaded. */
export async function paintBase(g: CanvasRenderingContext2D, frame: MapFrame, theme: MapTheme, detail = 0, alive: () => boolean = () => true): Promise<boolean> {
  const wanted = tilesFor(frame, detail);
  const loaded = await Promise.all(wanted.map((t) => loadTile(t.z, t.x, t.y).then((tile) => ({ t, p: pathsOf(tile) }), () => null)));
  if (!alive()) return false;
  const tiles = loaded.filter((v) => v !== null);
  if (tiles.length === 0) return false;
  const c = MAP_PAINT[theme];
  const ppm = pxPerMetre(frame.world, frame.lat);
  const w = roadWidths(ppm);
  g.fillStyle = c.land;
  g.fillRect(0, 0, frame.width, frame.height);
  g.lineCap = "round";
  g.lineJoin = "round";
  const each = (draw: (p: TilePaths, size: number) => void) => {
    for (const { t, p } of tiles) {
      const size = frame.world / 2 ** t.z;
      const x = t.x * size - frame.left;
      const y = t.y * size - frame.top;
      g.save();
      g.beginPath();
      g.rect(x, y, size, size);
      g.clip();
      g.translate(x, y);
      g.scale(size, size);
      draw(p, size);
      g.restore();
    }
  };
  each((p, size) => {
    // A hairline in the fill's own colour closes the seams between neighbouring tiles.
    const area = (key: Area, seam = true) => {
      g.fillStyle = c[key];
      g.fill(p.areas[key], key === "block" ? "nonzero" : "evenodd");
      if (seam) {
        g.strokeStyle = c[key];
        g.lineWidth = 0.6 / size;
        g.stroke(p.areas[key]);
      }
    };
    area("wood");
    area("park");
    area("beach");
    area("water");
    g.strokeStyle = c.water;
    g.lineWidth = Math.max(1, 5 * ppm) / size;
    g.stroke(p.streams);
    if (ppm > 0.16) area("block", false);
  });
  for (const road of ["paths", "street", "main", "avenue"] as const) {
    if (road === "paths" && ppm < 0.1) continue;
    each((p, size) => {
      g.strokeStyle = road === "paths" ? c.paths : c.road;
      g.lineWidth = w[road] / size;
      g.stroke(p.roads[road]);
    });
  }
  return true;
}

/** Web Mercator, as fractions of the world's width. */
export function project(p: { lat: number; lng: number }): [number, number] {
  const s = Math.sin((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180);
  return [p.lng / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

/** The frame that shows all of `points`, never closer than about 450 m across the short side. */
export function frameFor(points: readonly { lat: number; lng: number }[], width: number, height: number, pad: { x: number; top: number; bottom: number }): MapFrame | null {
  const ps = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (ps.length === 0 || width <= 0 || height <= 0) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of ps) {
    const [x, y] = project(p);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const lat = ps[0].lat;
  const least = 450 / (40_075_016.686 * Math.cos((lat * Math.PI) / 180));
  const world = Math.min(Math.max(1, width - pad.x * 2) / Math.max(least, x1 - x0), Math.max(1, height - pad.top - pad.bottom) / Math.max(least, y1 - y0));
  return { width, height, world, lat, left: ((x0 + x1) / 2) * world - width / 2, top: ((y0 + y1) / 2) * world - (pad.top + (height - pad.top - pad.bottom) / 2) };
}

/** Where the direction arrows go on a line in px: evenly spaced, on straight stretches, clear of the stops. */
export function arrowsOn(line: readonly [number, number][], stops: readonly [number, number][], every = 62): { x: number; y: number; angle: number }[] {
  const at: number[] = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const len = at[at.length - 1] ?? 0;
  if (len < 40) return [];
  const point = (d: number): [number, number] => {
    let i = 1;
    while (i < at.length - 1 && at[i] < d) i++;
    const t = Math.max(0, Math.min(1, (d - at[i - 1]) / (at[i] - at[i - 1] || 1)));
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  };
  const out: { x: number; y: number; angle: number }[] = [];
  const count = Math.max(1, Math.round(len / every));
  const span = len / count;
  for (let j = 0; j < count; j++) {
    let best: { x: number; y: number; angle: number; q: number } | null = null;
    for (let i = -8; i <= 8; i++) {
      const d = span * (j + 0.5 + i / 20);
      if (d < 7 || d > len - 7) continue;
      const [x, y] = point(d);
      if (stops.some(([a, b]) => Math.hypot(x - a, y - b) < 13) || out.some((o) => Math.hypot(x - o.x, y - o.y) < 22)) continue;
      const a = point(d - 7);
      const b = point(d + 7);
      const q = (Math.hypot(b[0] - a[0], b[1] - a[1]) / 14) * 3 - Math.abs(i) * 0.04;
      if (!best || q > best.q) best = { x, y, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2, q };
    }
    if (best && best.q > 1.6) out.push({ x: best.x, y: best.y, angle: best.angle });
  }
  return out;
}
