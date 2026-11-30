/**
 * "Is this Google place in the town the walker named?", answered from Google's own address (locality), compared by
 * name with the town as OpenStreetMap names it. Google's terms forbid testing Places coordinates against a town
 * outline (Maps Platform Terms 3.2.3(c)(iv)); see docs/PLACES-LOCALITY-PLAN-2026-11-30.md.
 */
import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";

/** From a Google place's address. Empty lists: Google named no town for it. */
export interface PlaceArea {
  locality: string[];
  sub: string[];
  country?: string;
}

/** The walker's town as OpenStreetMap names it. */
export interface TownArea {
  names: string[];
  /** The city a neighbourhood belongs to. */
  parents: string[];
  /** Google rarely names neighbourhoods, so one is "its city, and near its centre". */
  neighbourhood: boolean;
  centre?: Coordinates;
}

/** How far from a neighbourhood's centre still counts as in it. */
const NEIGHBOURHOOD_RADIUS_M = 1500;

/** Merged councils Google writes as one name, which a village's own name is only part of. */
const MERGED: Record<string, string[]> = { "גבעת עדה": ["בנימינה גבעת עדה"], כרכור: ["פרדס חנה כרכור"] };

export function areaKey(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/[֑-ֽֿ-ׇ]/g, "")
    .split(/[,|;]/)[0]
    .replace(/[\p{Pd}־]/gu, " ")
    .replace(/['"’‘“”׳״`]/g, "")
    .replace(/יי/g, "י")
    .replace(/וו/g, "ו")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** A name and the whole parts of a hyphenated one ("Tel Aviv-Yafo"); never a substring of a name. */
function keys(name: string): { full: string; parts: string[] } {
  const parts = name.split(/\s*[-–—]\s*/).map(areaKey).filter(Boolean);
  return { full: areaKey(name), parts: parts.length > 1 ? parts : [] };
}

function sameTown(a: string, b: string): boolean {
  const x = keys(a);
  const y = keys(b);
  return Boolean(x.full) && (x.full === y.full || x.parts.includes(y.full) || y.parts.includes(x.full));
}

const anyMatch = (found: string[], wanted: string[]): boolean => found.some((f) => wanted.some((w) => sameTown(f, w)));

export function inArea(place: PlaceArea, town: TownArea, at: Coordinates): boolean | "unknown" {
  if (!place.locality.length && !place.sub.length) return "unknown";
  const wanted = [...town.names, ...town.names.flatMap((n) => MERGED[areaKey(n)] ?? [])];
  if (anyMatch(place.sub, wanted)) return true;
  if (!town.neighbourhood) return anyMatch(place.locality, wanted);
  // The city alone is not enough: "Jaffa" must not let in all of Tel Aviv.
  if (!town.centre || !anyMatch(place.locality, [...town.parents, ...town.names])) return false;
  return haversineDistance(town.centre, at) <= NEIGHBOURHOOD_RADIUS_M;
}
