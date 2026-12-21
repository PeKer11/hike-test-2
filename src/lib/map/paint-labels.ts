import { MAP_PAINT, tilesFor, type MapFrame } from "./paint-map";
import type { MapTheme } from "./route-colors";
import { loadTile, type TileFeature } from "./vector-tiles";

export interface MapLabel {
  text: string;
  /** World fractions. */
  x: number;
  y: number;
  size: number;
  /** Lower is placed first. */
  rank: number;
  angle: number;
  /** Street names only fit when the street is this long on screen (world fraction). */
  room: number | null;
}

const PLACES: Record<string, [size: number, rank: number, from: number, to: number]> = {
  city: [17, 0, 0, 14],
  town: [16, 1, 0, 15],
  village: [15, 2, 11, 17],
  suburb: [15, 3, 12, 17],
  quarter: [14, 4, 13, 18],
  neighbourhood: [14, 5, 14, 19],
};

export function nameOf(f: TileFeature, lang: "he" | "en"): string {
  const t = f.tags;
  return String((lang === "he" ? t["name:he"] ?? t.name : t["name:en"] ?? t["name:latin"] ?? t.name) ?? "").trim();
}

/** The names a frame may show: towns, neighbourhoods and water; streets once close enough to read them. */
export async function labelsFor(frame: MapFrame, lang: "he" | "en"): Promise<MapLabel[]> {
  const zoom = Math.log2(frame.world / 256);
  const out: MapLabel[] = [];
  const tiles = await Promise.all(tilesFor(frame).map((t) => loadTile(t.z, t.x, t.y).then((tile) => ({ t, tile }), () => null)));
  for (const hit of tiles) {
    if (!hit) continue;
    const n = 2 ** hit.t.z;
    const add = (layer: string, make: (f: TileFeature, at: (p: [number, number]) => [number, number]) => MapLabel | null) => {
      const data = hit.tile[layer];
      if (!data) return;
      const at = ([x, y]: [number, number]): [number, number] => [(hit.t.x + x / data.extent) / n, (hit.t.y + y / data.extent) / n];
      for (const f of data.features) {
        const label = make(f, at);
        if (label?.text) out.push(label);
      }
    };
    add("place", (f, at) => {
      const kind = PLACES[String(f.tags.class)];
      if (!kind || f.type !== 1 || !f.parts[0] || zoom < kind[2] || zoom > kind[3]) return null;
      const [x, y] = at(f.parts[0][0]);
      return { text: nameOf(f, lang), x, y, size: kind[0], rank: kind[1] + (Number(f.tags.rank) || 0) / 100, angle: 0, room: null };
    });
    add("water_name", (f, at) => {
      if (f.type !== 1 || !f.parts[0]) return null;
      const [x, y] = at(f.parts[0][0]);
      return { text: nameOf(f, lang), x, y, size: 15, rank: 2.5, angle: 0, room: null };
    });
    if (zoom >= 15.5) {
      add("transportation_name", (f, at) => {
        if (f.type !== 2) return null;
        const line = f.parts.reduce<[number, number][]>((a, b) => (b.length > a.length ? b : a), []);
        if (line.length < 2) return null;
        // The longest straight stretch carries the name.
        let best = 0;
        let i = 1;
        for (let k = 1; k < line.length; k++) {
          const d = Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
          if (d > best) {
            best = d;
            i = k;
          }
        }
        const a = at(line[i - 1]);
        const b = at(line[i]);
        let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (angle > Math.PI / 2) angle -= Math.PI;
        if (angle < -Math.PI / 2) angle += Math.PI;
        const main = ["primary", "secondary", "tertiary", "trunk"].includes(String(f.tags.class));
        return { text: nameOf(f, lang), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, size: main ? 13 : 12, rank: main ? 6 : 7, angle, room: Math.hypot(b[0] - a[0], b[1] - a[1]) };
      });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || (b.room ?? 0) - (a.room ?? 0));
}

/** Draw the names that fit, most important first; the same name is never drawn twice. */
export function paintLabels(g: CanvasRenderingContext2D, labels: MapLabel[], frame: MapFrame, theme: MapTheme, font: string, keepOff: { x: number; y: number }[] = []) {
  const c = MAP_PAINT[theme];
  const taken: [number, number, number, number][] = keepOff.map((p) => [p.x, p.y, 22, 18]);
  const said = new Set<string>();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  for (const l of labels) {
    if (said.has(l.text)) continue;
    const x = l.x * frame.world - frame.left;
    const y = l.y * frame.world - frame.top;
    g.font = `600 ${l.size}px ${font}`;
    const w = g.measureText(l.text).width;
    if (l.room !== null && l.room * frame.world < w * 0.8) continue;
    const hw = (Math.abs(Math.cos(l.angle)) * w + Math.abs(Math.sin(l.angle)) * l.size) / 2 + 5;
    const hh = (Math.abs(Math.sin(l.angle)) * w + Math.abs(Math.cos(l.angle)) * l.size) / 2 + 4;
    if (x - hw < 0 || x + hw > frame.width || y - hh < 0 || y + hh > frame.height) continue;
    if (taken.some(([a, b, m, n]) => Math.abs(a - x) < m + hw && Math.abs(b - y) < n + hh)) continue;
    taken.push([x, y, hw, hh]);
    said.add(l.text);
    g.save();
    g.translate(x, y);
    g.rotate(l.angle);
    g.strokeStyle = c.halo;
    g.lineWidth = 3.5;
    g.strokeText(l.text, 0, 0);
    g.fillStyle = c.label;
    g.fillText(l.text, 0, 0);
    g.restore();
  }
}
