/**
 * A Binyamina-like street "ladder": two east-west streets 120 m apart, joined by a rung every ~150 m.
 * `router` is Dijkstra on that graph; it drops every edge whose midpoint lies inside an avoid polygon and
 * throws when nothing routes, as the real router does.
 */
import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import type { AvoidPolygons } from "@/lib/walk/clean-route";
import { OrsNoRouteError } from "@/lib/walk/ors-errors";

export const NORTH = 32.519;
export const SOUTH = 32.5179;
const WEST = 34.946;
const RUNG_DEG = 0.0016;
const RUNGS = 8; // rungs 0..7, ~1050 m of street
const STREET_PIECES = 6; // ~25 m each
const RUNG_PIECES = 5;

export const START: Coordinates = { lat: NORTH, lng: WEST };
export const GAN_MEIR: Coordinates = { lat: NORTH, lng: WEST + 2 * RUNG_DEG }; // ~300 m
export const FALAFEL: Coordinates = { lat: NORTH, lng: WEST + 6 * RUNG_DEG }; // ~900 m

const key = (p: Coordinates) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

function insideAny(p: Coordinates, avoid: AvoidPolygons | null): boolean {
  return (avoid?.coordinates ?? []).some(([ring]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}

function crosses(a: Coordinates, b: Coordinates, c: number[], d: number[]): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return (
    side(a.lng, a.lat, b.lng, b.lat, c[0], c[1]) !== side(a.lng, a.lat, b.lng, b.lat, d[0], d[1]) &&
    side(c[0], c[1], d[0], d[1], a.lng, a.lat) !== side(c[0], c[1], d[0], d[1], b.lng, b.lat)
  );
}

function touchesAny(a: Coordinates, b: Coordinates, avoid: AvoidPolygons | null): boolean {
  return insideAny(a, avoid) || insideAny(b, avoid) || (avoid?.coordinates ?? []).some(([ring]) => ring.some((c, i) => i > 0 && crosses(a, b, ring[i - 1], c)));
}

/** `touch`: block every edge that touches an avoid polygon, not only one whose middle lies inside. */
export function ladder(opts: { deadEnd?: boolean; touch?: boolean } = {}) {
  const nodes = new Map<string, Coordinates>();
  const edges: Array<[string, string]> = [];
  const line = (a: Coordinates, b: Coordinates, pieces: number) => {
    let prev: string | null = null;
    for (let i = 0; i <= pieces; i += 1) {
      const p = { lat: a.lat + ((b.lat - a.lat) * i) / pieces, lng: a.lng + ((b.lng - a.lng) * i) / pieces };
      const k = key(p);
      if (!nodes.has(k)) nodes.set(k, p);
      if (prev && prev !== k) edges.push([prev, k]);
      prev = k;
    }
  };
  for (const lat of opts.deadEnd ? [NORTH] : [NORTH, SOUTH]) {
    for (let r = 0; r < RUNGS - 1; r += 1) line({ lat, lng: WEST + r * RUNG_DEG }, { lat, lng: WEST + (r + 1) * RUNG_DEG }, STREET_PIECES);
  }
  if (!opts.deadEnd) {
    for (let r = 0; r < RUNGS; r += 1) line({ lat: NORTH, lng: WEST + r * RUNG_DEG }, { lat: SOUTH, lng: WEST + r * RUNG_DEG }, RUNG_PIECES);
  }

  const snap = (p: Coordinates) => [...nodes].reduce((best, n) => (haversineDistance(p, n[1]) < haversineDistance(p, best[1]) ? n : best))[0];

  function leg(from: string, to: string, graph: Map<string, Array<[string, number]>>): string[] {
    const dist = new Map<string, number>([[from, 0]]);
    const back = new Map<string, string>();
    const open = new Set<string>([from]);
    while (open.size > 0) {
      const at = [...open].reduce((a, b) => (dist.get(b)! < dist.get(a)! ? b : a));
      open.delete(at);
      if (at === to) break;
      for (const [next, d] of graph.get(at) ?? []) {
        const total = dist.get(at)! + d;
        if (total < (dist.get(next) ?? Infinity)) {
          dist.set(next, total);
          back.set(next, at);
          open.add(next);
        }
      }
    }
    if (!dist.has(to)) throw new OrsNoRouteError("no route");
    const path = [to];
    while (path[0] !== from) path.unshift(back.get(path[0])!);
    return path;
  }

  return async function router(waypoints: Coordinates[], avoid: AvoidPolygons | null = null): Promise<Coordinates[]> {
    const graph = new Map<string, Array<[string, number]>>();
    for (const [a, b] of edges) {
      const pa = nodes.get(a)!;
      const pb = nodes.get(b)!;
      if (opts.touch ? touchesAny(pa, pb, avoid) : insideAny({ lat: (pa.lat + pb.lat) / 2, lng: (pa.lng + pb.lng) / 2 }, avoid)) continue;
      const d = haversineDistance(pa, pb);
      graph.set(a, [...(graph.get(a) ?? []), [b, d]]);
      graph.set(b, [...(graph.get(b) ?? []), [a, d]]);
    }
    const out: string[] = [snap(waypoints[0])];
    for (const w of waypoints.slice(1)) out.push(...leg(out[out.length - 1], snap(w), graph).slice(1));
    return out.map((k) => nodes.get(k)!);
  };
}

export const lengthM = (path: Coordinates[]) => path.reduce((sum, p, i) => sum + (i ? haversineDistance(path[i - 1], p) : 0), 0);

/** Google/ORS encoded polyline, precision 5 (what the router answers with). */
export function encodePolyline(path: Coordinates[]): string {
  let lastLat = 0;
  let lastLng = 0;
  const chunk = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    let out = "";
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return out + String.fromCharCode(v + 63);
  };
  return path
    .map((p) => {
      const lat = Math.round(p.lat * 1e5);
      const lng = Math.round(p.lng * 1e5);
      const s = chunk(lat - lastLat) + chunk(lng - lastLng);
      lastLat = lat;
      lastLng = lng;
      return s;
    })
    .join("");
}
