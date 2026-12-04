/** Pins closer than this on screen become one bubble with a count. */
export const MERGE_PX = 32;
/** The most places drawn at once (pins and the places inside bubbles). */
export const MAX_PLACES = 12;
/** Pins with a name under them: the places nearest the route. */
export const MAX_LABELS = 5;
/** Names appear from this zoom. */
export const LABEL_ZOOM = 17;

export interface PlaceLike {
  key: string;
  lat: number;
  lng: number;
  /** Metres off the route; set only for places the walk's own route passes. */
  offRouteM?: number;
}

export interface PlaceBubble<T extends PlaceLike> {
  key: string;
  lat: number;
  lng: number;
  items: T[];
}

/** Web-Mercator ground resolution: metres per screen pixel at a latitude and zoom. */
export function metresPerPixel(lat: number, zoom: number): number {
  return (156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const dy = (a.lat - b.lat) * 111_320;
  const dx = (a.lng - b.lng) * 111_320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(dx, dy);
};

/**
 * At most `limit` places: the route's own places first, nearest the route first, then the rest by distance from the
 * map centre. Returned in that order.
 */
export function pickPlaces<T extends PlaceLike>(items: T[], centre: { lat: number; lng: number }, limit: number = MAX_PLACES): T[] {
  const route = items.filter((i) => i.offRouteM !== undefined).sort((a, b) => a.offRouteM! - b.offRouteM!);
  const rest = items.filter((i) => i.offRouteM === undefined).sort((a, b) => metres(a, centre) - metres(b, centre));
  return [...route, ...rest].slice(0, limit);
}

/** Merge places that fall within `mergePx` screen pixels of each other at this zoom. A bubble sits at its places' mean. */
export function clusterPlaces<T extends PlaceLike>(items: T[], zoom: number, mergePx: number = MERGE_PX): PlaceBubble<T>[] {
  const out: PlaceBubble<T>[] = [];
  const reach = (items[0] ? metresPerPixel(items[0].lat, zoom) : 1) * mergePx;
  for (const item of items) {
    const home = out.find((b) => metres(b, item) < reach);
    if (!home) {
      out.push({ key: item.key, lat: item.lat, lng: item.lng, items: [item] });
      continue;
    }
    home.items.push(item);
    home.lat = home.items.reduce((s, i) => s + i.lat, 0) / home.items.length;
    home.lng = home.items.reduce((s, i) => s + i.lng, 0) / home.items.length;
  }
  return out;
}

/** Keys of the places that get a name: the route places nearest the route, from zoom `LABEL_ZOOM` only. */
export function labelledKeys(items: PlaceLike[], zoom: number): Set<string> {
  if (zoom < LABEL_ZOOM) return new Set();
  return new Set(
    items
      .filter((i) => i.offRouteM !== undefined)
      .sort((a, b) => a.offRouteM! - b.offRouteM!)
      .slice(0, MAX_LABELS)
      .map((i) => i.key),
  );
}

/** A name short enough to sit under a 22 px pin. */
export function shortName(name: string, max = 16): string {
  const n = name.trim();
  return n.length > max ? `${n.slice(0, max - 1).trimEnd()}…` : n;
}
