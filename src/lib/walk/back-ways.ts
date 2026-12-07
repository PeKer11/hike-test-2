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
/** A back-way's mouth is where it joins a street: the first and last 12 m of it say nothing about walking on it. */
export const MOUTH_M = 12;
/** A back-way shorter than this is a driveway apron, not an alley. */
const MIN_WAY_M = 30;
/** Only walking along a back-way counts, not passing or crossing it: within 30 degrees of its direction. */
const ALONG_COS = Math.cos((30 * Math.PI) / 180);
const MAX_WAYS = 800;
const MAX_QUERY_POINTS = 60;

export interface BackWay {
  path: Coordinates[];
  /** Closed to the public (access private or no, and walking is not allowed). */
  private?: boolean;
  /** `highway=steps`: short, so the length and mouth rules below do not apply to it. */
  steps?: boolean;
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
  // Steps up to somebody's house: unnamed and not marked for walkers. Named or foot-marked stairs are public.
  if (tags.highway === "steps" && !tags.name && !FOOT_OK.has(tags.foot ?? "")) return true;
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
    const closed = ["private", "no"].includes(el.tags?.access ?? "") && !FOOT_OK.has(el.tags?.foot ?? "");
    out.push({
      path: el.geometry.map((g) => ({ lat: g.lat, lng: g.lon })),
      ...(closed ? { private: true } : {}),
      ...(el.tags?.highway === "steps" ? { steps: true } : {}),
    });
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

/** The line the ways are fetched around, and the one a new route is checked against: the same 60 points. */
export function corridorLine(route: Coordinates[]): Coordinates[] {
  return thinRoute(route);
}

/** One Overpass query for every back-way within CORRIDOR_M of the route line. */
export function corridorQuery(route: Coordinates[]): string {
  const pts = corridorLine(route)
    .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
    .join(",");
  const around = `(around:${CORRIDOR_M},${pts})`;
  return (
    `[out:json][timeout:8];(` +
    `way["highway"="service"]["service"~"^(alley|driveway|parking_aisle)$"]${around};` +
    `way["highway"]["access"~"^(private|no|customers|destination)$"]${around};` +
    `way["highway"="steps"][!"name"]${around};` +
    `way["highway"="corridor"]${around};` +
    `way["highway"]["indoor"="yes"]${around};` +
    `way["highway"]["covered"="yes"]${around};` +
    `way["highway"="footway"]["tunnel"="yes"]${around};` +
    `);out tags geom ${MAX_WAYS};`
  );
}

type Seg = { ax: number; ay: number; bx: number; by: number };
/** `flag`: FLAG_CLOSED / FLAG_STEPS bits of the way the segment belongs to (0 for an ordinary back-way). */
type DirSeg = Seg & { ux: number; uy: number; flag: number };
const FLAG_CLOSED = 1;
const FLAG_STEPS = 2;

function toSegs(path: Coordinates[], toXY: (p: Coordinates) => { x: number; y: number }): Seg[] {
  const pts = path.map(toXY);
  const segs: Seg[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) segs.push({ ax: pts[i].x, ay: pts[i].y, bx: pts[i + 1].x, by: pts[i + 1].y });
  return segs;
}

/** The part of a line between `from` and `to` metres along it, as segments with unit directions. */
function trimmedSegs(path: Coordinates[], toXY: (p: Coordinates) => { x: number; y: number }, from: number, to: number, flag = 0): DirSeg[] {
  const out: DirSeg[] = [];
  let at = 0;
  const pts = path.map(toXY);
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const s = Math.max(from - at, 0);
    const e = Math.min(to - at, len);
    if (len > 0 && e > s) {
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      out.push({ ax: a.x + ux * s, ay: a.y + uy * s, bx: a.x + ux * e, by: a.y + uy * e, ux, uy, flag });
    }
    at += len;
  }
  return out;
}

function pathLength(path: Coordinates[], toXY: (p: Coordinates) => { x: number; y: number }): number {
  const pts = path.map(toXY);
  let len = 0;
  for (let i = 0; i < pts.length - 1; i += 1) len += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  return len;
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

/**
 * Within `r` of a back-way segment that the walker is walking along (route direction `ux,uy`), not past or across.
 * Returns -1 for none, else the OR of the flags of every such segment.
 */
function alongOf(px: number, py: number, ux: number, uy: number, segs: DirSeg[], r: number): number {
  let hit = -1;
  for (const s of segs) {
    if (px < Math.min(s.ax, s.bx) - r || px > Math.max(s.ax, s.bx) + r || py < Math.min(s.ay, s.by) - r || py > Math.max(s.ay, s.by) + r) continue;
    if (Math.abs(ux * s.ux + uy * s.uy) < ALONG_COS) continue;
    if (distToSeg(px, py, s) <= r) hit = (hit < 0 ? 0 : hit) | s.flag;
  }
  return hit;
}

export interface BackWayMeasure {
  routeM: number;
  backWayM: number;
  /** Separate stretches of at least 10 m. */
  runs: number;
  /** Those stretches as lines along the route, for steering around them. */
  lines: Coordinates[][];
  /** Per line: it runs on closed-to-the-public ways or on house steps, so it counts however short. */
  strictRuns: boolean[];
  /** Metres on closed-to-the-public ways or on house steps (not the "nobody looked here" stretches). */
  strictM: number;
  /** Metres on house steps. */
  stepsM: number;
}

/**
 * How much of `route` runs along a back-way: within 8 m of it and going the way it goes, not counting the first and last
 * 12 m of a back-way (where it joins a street) and ignoring back-ways under 30 m. With `corridor` (the line the ways were
 * fetched around), stretches farther from it than the fetch reached count as back-way: nobody looked there, so assume the worst.
 */
export function measureBackWays(route: Coordinates[], ways: BackWay[], corridor?: Coordinates[]): BackWayMeasure {
  if (route.length < 2) return { routeM: 0, backWayM: 0, runs: 0, lines: [], strictRuns: [], strictM: 0, stepsM: 0 };
  const { toXY } = localProjector(route[0]);
  const waySegs = ways.flatMap((w) => {
    const len = pathLength(w.path, toXY);
    // Closed ways and steps are short and the point of the check: no minimum length, and only a quarter off each end.
    if (w.private || w.steps) {
      const mouth = Math.min(MOUTH_M, len / 4);
      return len < 1 ? [] : trimmedSegs(w.path, toXY, mouth, len - mouth, (w.private ? FLAG_CLOSED : 0) | (w.steps ? FLAG_STEPS : 0));
    }
    return len < MIN_WAY_M ? [] : trimmedSegs(w.path, toXY, MOUTH_M, len - MOUTH_M);
  });
  const corridorSegs = corridor && corridor.length >= 2 ? toSegs(corridor, toXY) : null;
  const pts = route.map(toXY);

  let routeM = 0;
  let backWayM = 0;
  let runs = 0;
  let strictM = 0;
  let stepsM = 0;
  const lines: Coordinates[][] = [];
  const strictRuns: boolean[] = [];
  let run: Array<{ x: number; y: number }> = [];
  let runM = 0;
  let runStrict = false;
  let lastDir = { ux: 1, uy: 0 };
  const closeRun = () => {
    if (runM >= MIN_RUN_M || runStrict) {
      runs += 1;
      // One sample is a point: give a short strict run the length it covered so it can still be steered around.
      if (run.length === 1) {
        const h = runM / 2;
        run = [{ x: run[0].x - lastDir.ux * h, y: run[0].y - lastDir.uy * h }, { x: run[0].x + lastDir.ux * h, y: run[0].y + lastDir.uy * h }];
      }
      lines.push(run.map((p) => localProjector(route[0]).toLatLng(p.x, p.y)));
      strictRuns.push(runStrict);
    }
    run = [];
    runM = 0;
    runStrict = false;
  };
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const n = Math.max(1, Math.ceil(len / SAMPLE_M));
    const piece = len / n;
    for (let k = 0; k < n; k += 1) {
      const t = (k + 0.5) / n;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      routeM += piece;
      const hit = alongOf(x, y, ux, uy, waySegs, BACK_WAY_NEAR_M);
      const back = hit >= 0 || (corridorSegs !== null && !withinOf(x, y, corridorSegs, OUTSIDE_CORRIDOR_M));
      if (back) {
        backWayM += piece;
        runM += piece;
        run.push({ x, y });
        lastDir = { ux, uy };
        if (hit > 0) {
          strictM += piece;
          runStrict = true;
          if (hit & FLAG_STEPS) stepsM += piece;
        }
      } else {
        closeRun();
      }
    }
  }
  closeRun();
  return { routeM, backWayM, runs, lines, strictRuns, strictM, stepsM };
}

/** Whether the share of back-way on a route is worth one comparison: more than 80 m or 10% (night: 40 m or 5%). */
export function worthComparing(backWayM: number, routeM: number, night: boolean, strictM = 0): boolean {
  // Any stretch closed to the public, or any house steps, is worth one compare however short.
  if (strictM > 0) return true;
  const metres = night ? 40 : 80;
  const share = night ? 0.05 : 0.1;
  return backWayM > metres || (routeM > 0 && backWayM / routeM > share);
}
