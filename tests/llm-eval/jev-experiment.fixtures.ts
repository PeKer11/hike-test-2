import type { Coordinates } from "@/lib/types";

/** A small fixed Tel Aviv-like world for the experiment: places by kind around one start, and a router that needs no network. */
export const START: Coordinates = { lat: 32.0668, lng: 34.7668 };

interface Fixture {
  placeId: string;
  name: string;
  cat: string;
  primaryType: string;
  rating: number;
  dLat: number;
  dLng: number;
}

const KINDS: Array<[string, string, string]> = [
  ["park", "park", "Park"],
  ["food", "restaurant", "Cafe"],
  ["museum", "museum", "Museum"],
  ["shopping", "market", "Market"],
  ["landmark", "tourist_attraction", "Landmark"],
  ["viewpoint", "scenic_spot", "Viewpoint"],
];

const FIXTURES: Fixture[] = KINDS.flatMap(([cat, primaryType, label], k) =>
  [0, 1, 2, 3].map((i): Fixture => ({
    placeId: `fx-${cat}-${i}`,
    name: `${label} ${i + 1}`,
    cat,
    primaryType,
    rating: 4 + ((k + i) % 10) / 10,
    dLat: (Math.sin((k * 4 + i) * 1.7) * 0.006),
    dLng: (Math.cos((k * 4 + i) * 1.3) * 0.007),
  })),
);

export const fixturePlaces = (cat?: string) =>
  FIXTURES.filter((f) => !cat || f.cat === cat).map((f) => ({
    placeId: f.placeId,
    name: f.name,
    coordinates: { lat: START.lat + f.dLat, lng: START.lng + f.dLng },
    primaryType: f.primaryType,
    types: [f.primaryType],
    rating: f.rating,
    ratingCount: 200,
  }));

/**
 * Straight legs with a bend to the left of the direction of travel (8% of the leg), so a way back never retraces the
 * way out: a loop of any stops can pass the no-repeat rule without a real router.
 */
export function bentRoute(waypoints: Coordinates[]): Coordinates[] {
  const out: Coordinates[] = [];
  waypoints.forEach((p, i) => {
    if (i === 0) {
      out.push(p);
      return;
    }
    const q = waypoints[i - 1];
    const dLat = p.lat - q.lat;
    const dLng = p.lng - q.lng;
    out.push({ lat: (p.lat + q.lat) / 2 - dLng * 0.08, lng: (p.lng + q.lng) / 2 + dLat * 0.08 }, p);
  });
  return out;
}
