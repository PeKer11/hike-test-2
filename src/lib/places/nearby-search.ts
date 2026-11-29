import { GROUPS, type Group } from "@/components/map/top-rated-groups";
import { distanceM } from "@/lib/places/match";

/**
 * "What's around" (R6-5): one Google Places searchNearby per search for every kind of place, sorted on the device.
 * Results live in memory only (Google's terms: only the place id may be kept), and searches are capped per session
 * and per day on this device. The real cap is the owner's Cloud Console quota.
 */
export const SEARCHES_PER_SESSION = 15;
export const SEARCHES_PER_DAY = 40;
const SESSION_KEY = "traike-explore-searches";
const DAY_KEY = "traike-explore-searches-day";
export const MIN_REVIEWS_FOR_TOP = 25;

export interface NearbyPlace {
  placeId: string;
  name: string;
  lat: number;
  lng: number;
  rating?: number;
  ratingCount?: number;
  distM: number;
  group: Group;
  primaryType?: string;
}

export type SortMode = "recommended" | "rating";

const LIMIT_LINE = { he: "הגעת למגבלת החיפושים להיום", en: "You've reached today's search limit" } as const;
const FAILED_LINE = { he: "לא הצלחתי לטעון מקומות. נסו שוב.", en: "Couldn't load places. Try again." } as const;

const ALL_TYPES = [...new Set(Object.values(GROUPS).flatMap((g) => g.types))];
const groupOf = (type: string | null | undefined): Group =>
  (Object.keys(GROUPS) as Group[]).find((g) => type && GROUPS[g].types.includes(type)) ?? "sights";

function today(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Counts one search if the session and the day still allow it. Blocked storage: allowed (the quota is the guard). */
export function takeSearch(now = Date.now()): boolean {
  try {
    const session = Number(sessionStorage.getItem(SESSION_KEY) ?? 0);
    const raw = localStorage.getItem(DAY_KEY);
    const day = raw ? (JSON.parse(raw) as { d: string; n: number }) : null;
    const used = day && day.d === today(now) ? day.n : 0;
    if (session >= SEARCHES_PER_SESSION || used >= SEARCHES_PER_DAY) return false;
    sessionStorage.setItem(SESSION_KEY, String(session + 1));
    localStorage.setItem(DAY_KEY, JSON.stringify({ d: today(now), n: used + 1 }));
    return true;
  } catch {
    return true;
  }
}

interface PlacesLib {
  Place: { searchNearby: (req: Record<string, unknown>) => Promise<{ places: Array<Record<string, unknown>> }> };
  SearchNearbyRankPreference: { POPULARITY: unknown };
}

type LatLngLike = { lat: () => number; lng: () => number };

/** One nearby search around `center`: every kind of place, or one group. */
export async function searchAround(
  lib: PlacesLib,
  center: { lat: number; lng: number },
  opts: { lang: "he" | "en"; radius: number; group?: Group },
): Promise<{ ok: true; places: NearbyPlace[] } | { ok: false; message: string }> {
  if (!takeSearch()) return { ok: false, message: LIMIT_LINE[opts.lang] };
  try {
    const { places } = await lib.Place.searchNearby({
      locationRestriction: { center, radius: opts.radius },
      includedPrimaryTypes: opts.group ? GROUPS[opts.group].types : ALL_TYPES,
      fields: ["id", "displayName", "location", "rating", "userRatingCount", "primaryType"],
      rankPreference: lib.SearchNearbyRankPreference.POPULARITY,
      maxResultCount: 20,
      language: opts.lang,
    });
    return {
      ok: true,
      places: places.flatMap((p) => {
        const loc = p.location as LatLngLike | undefined;
        if (!loc || typeof p.id !== "string") return [];
        const lat = loc.lat();
        const lng = loc.lng();
        return [
          {
            placeId: p.id,
            name: typeof p.displayName === "string" ? p.displayName : "",
            lat,
            lng,
            ...(typeof p.rating === "number" ? { rating: p.rating } : {}),
            ...(typeof p.userRatingCount === "number" ? { ratingCount: p.userRatingCount } : {}),
            distM: Math.round(distanceM(center.lat, center.lng, lat, lng)),
            group: opts.group ?? groupOf(p.primaryType as string | undefined),
            ...(typeof p.primaryType === "string" ? { primaryType: p.primaryType } : {}),
          },
        ];
      }),
    };
  } catch {
    return { ok: false, message: FAILED_LINE[opts.lang] };
  }
}

/** Rating x log(reviews), halved at radius/5 of distance: near places beat slightly better far ones. */
export const recommendedScore = (p: NearbyPlace, radius: number) => ((p.rating ?? 0) * Math.log10((p.ratingCount ?? 0) + 1)) / (1 + p.distM / (radius / 5));

/** "מומלץ" weighs rating, reviews and distance; "הכי גבוה" is rating then review count, among places with enough reviews. */
export function sortPlaces(list: NearbyPlace[], mode: SortMode, radius: number): NearbyPlace[] {
  if (mode === "rating") {
    return list
      .filter((p) => (p.ratingCount ?? 0) >= MIN_REVIEWS_FOR_TOP)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0));
  }
  return [...list].sort((a, b) => recommendedScore(b, radius) - recommendedScore(a, radius));
}
