import type { Coordinates } from "@/lib/types";
import { localProjector } from "./route-frame";

/** A route piece within this far of a back-way counts as walking on it. */
export const BACK_WAY_NEAR_M = 8;
/** How far around the route the ways are fetched, so a detour can be measured too. */
export const CORRIDOR_M = 150;
/** A new route this far from the fetched corridor has not been looked at: it counts as back-way. */
const OUTSIDE_CORRIDOR_M = CORRIDOR_M - 10;
/** A stretch shorter than this is not "an alley". */
const MIN_RUN_M = 10;
const SAMPLE_M = 5;
const MAX_WAYS = 800;
const MAX_QUERY_POINTS = 60;

export interface BackWay {
  path: Coordinates[];
}

interface WayElement {
  type: string;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

const PRIVATE_ACCESS = new Set(["private", "no", "customers", "destination"]);
const FOOT_OK = new Set(["yes", "designated", "permissive"]);

/**
 * OSM tags that describe a back-way: a street a walker is unlikely to want to be led through. Physical and
 * access traits only. A way marked private that says walking is allowed (`foot=yes`) is not one.
 */
export function isBackWay(tags: Record<string, string> | undefined): boolean {
  if (!tags?.highway) return false;
  if (tags.highway === "service" && ["alley", "driveway", "parking_aisle"].includes(tags.service ?? "")) return true;
  if (PRIVATE_ACCESS.has(tags.access ?? "") && !FOOT_OK.has(tags.foot ?? "")) return true;
  if (tags.highway === "corridor") return true;
  if (tags.indoor === "yes") return true;
  if (tags.covered === "yes") return true;
  if (tags.tunnel === "yes" && tags.highway === "footway") return true;
  return false;
}

export function parseBackWays(elements: WayElement[]): BackWay[] {
  const out: BackWay[] = [];
  for (const el of elements) {
    if (el.type !== "way" || !el.geometry || el.geometry.length < 2 || !isBackWay(el.tags)) continue;
    out.push({ path: el.geometry.map((g) => ({ lat: g.lat, lng: g.lon })) });
    if (out.length >= MAX_WAYS) break;
  }
  return out;
}

/** About `maxPoints` points of the route, always keeping both ends. */
export function thinRoute(route: Coordinates[], maxPoints = MAX_QUERY_POINTS): Coordinates[] {
  if (route.length <= maxPoints) return route;
  const step = (route.length - 1) / (maxPoints - 1);
  const out: Coordinates[] = [];
  for (let i = 0; i < maxPoints - 1; i += 1) out.push(route[Math.round(i * step)]);
  out.push(route[route.length - 1]);
  return out;
}

/** One Overpass query for every back-way within CORRIDOR_M of the route line. */
export function corridorQuery(route: Coordinates[]): string {
  const pts = thinRoute(route)
    .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
    .join(",");
  const around = `(around:${CORRIDOR_M},${pts})`;
  return (
    `[out:json][timeout:8];(` +
    `way["highway"="service"]["service"~"^(alley|driveway|parking_aisle)$"]${around};` +
    `way["highway"]["access"~"^(private|no|customers|destination)$"]${around};` +
    `way["highway"="corridor"]${around};` +
    `way["highway"]["indoor"="yes"]${around};` +
    `way["highway"]["covered"="yes"]${around};` +
    `way["highway"="footway"]["tunnel"="yes"]${around};` +
    `);out tags geom ${MAX_WAYS};`
  );
}

type Seg = { ax: number; ay: number; bx: number; by: number };

function toSegs(path: Coordinates[], toXY: (p: Coordinates) => { x: number; y: number }): Seg[] {
  const pts = path.map(toXY);
  const segs: Seg[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) segs.push({ ax: pts[i].x, ay: pts[i].y, bx: pts[i + 1].x, by: pts[i + 1].y });
  return segs;
}

function distToSeg(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / len2));
  return Math.hypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

function withinOf(px: number, py: number, segs: Seg[], r: number): boolean {
  for (const s of segs) {
    // Cheap reject before the exact distance.
    if (px < Math.min(s.ax, s.bx) - r || px > Math.max(s.ax, s.bx) + r || py < Math.min(s.ay, s.by) - r || py > Math.max(s.ay, s.by) + r) continue;
    if (distToSeg(px, py, s) <= r) return true;
  }
  return false;
}

export interface BackWayMeasure {
  routeM: number;
  backWayM: number;
  /** Separate stretches of at least 10 m. */
  runs: number;
}

/**
 * How much of `route` runs on, or within 8 m of, a back-way. With `corridor` (the line the ways were fetched around),
 * stretches farther from it than the fetch reached count as back-way: nobody looked there, so assume the worst.
 */
export function measureBackWays(route: Coordinates[], ways: BackWay[], corridor?: Coordinates[]): BackWayMeasure {
  if (route.length < 2) return { routeM: 0, backWayM: 0, runs: 0 };
  const { toXY } = localProjector(route[0]);
  const waySegs = ways.flatMap((w) => toSegs(w.path, toXY));
  const corridorSegs = corridor && corridor.length >= 2 ? toSegs(corridor, toXY) : null;
  const pts = route.map(toXY);

  let routeM = 0;
  let backWayM = 0;
  let runs = 0;
  let run = 0;
  const closeRun = () => {
    if (run >= MIN_RUN_M) runs += 1;
    run = 0;
  };
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const n = Math.max(1, Math.ceil(len / SAMPLE_M));
    const piece = len / n;
    for (let k = 0; k < n; k += 1) {
      const t = (k + 0.5) / n;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      routeM += piece;
      const back = withinOf(x, y, waySegs, BACK_WAY_NEAR_M) || (corridorSegs !== null && !withinOf(x, y, corridorSegs, OUTSIDE_CORRIDOR_M));
      if (back) {
        backWayM += piece;
        run += piece;
      } else {
        closeRun();
      }
    }
  }
  closeRun();
  return { routeM, backWayM, runs };
}

/** Whether the share of back-way on a route is worth one comparison: more than 80 m or 10% (night: 40 m or 5%). */
export function worthComparing(backWayM: number, routeM: number, night: boolean): boolean {
  const metres = night ? 40 : 80;
  const share = night ? 0.05 : 0.1;
  return backWayM > metres || (routeM > 0 && backWayM / routeM > share);
}
