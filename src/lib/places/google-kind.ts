/**
 * What a Google place is, from its own types: our category, whether it is somewhere to sleep, and the words for a
 * stop's type line. Pure (no server code), so the chat server and the client use the same table.
 */
import type { AttractionCategory } from "@/lib/types";

/** Google types of a place to sleep. Such a place stays category "other" but is marked as lodging. */
const LODGING = new Set(["lodging", "hotel", "hostel", "resort_hotel", "motel", "guest_house", "bed_and_breakfast", "inn", "extended_stay_hotel"]);

/** Google place types to ask for, per kind of stop. Also the base table for classifying a place (and the search requests). */
export const CATEGORY_TYPES: Record<AttractionCategory, string[]> = {
  food: ["restaurant", "cafe", "bakery"],
  nature: ["national_park", "hiking_area", "nature_preserve"],
  park: ["park", "garden"],
  museum: ["museum", "art_gallery"],
  landmark: ["tourist_attraction", "historical_landmark", "monument"],
  viewpoint: ["observation_deck", "scenic_spot"],
  religious: ["synagogue", "church", "mosque"],
  shopping: ["market", "shopping_mall"],
  entertainment: ["movie_theater", "performing_arts_theater", "amusement_park"],
  other: ["tourist_attraction"],
};

/** Types added later: tried only when the base table matched nothing, so no old category changes. */
const ADDED_TYPES: Partial<Record<AttractionCategory, string[]>> = {
  food: ["coffee_shop", "bar", "food_court"],
  nature: ["nature_reserve", "beach"],
  religious: ["place_of_worship", "hindu_temple", "buddhist_temple"],
  landmark: ["historical_place"],
};

/** Google names many kinds of eatery and shop with a suffix ("thai_restaurant", "book_store"). */
function suffixCategory(type: string): AttractionCategory | null {
  if (type.endsWith("_restaurant")) return "food";
  if (type === "store" || type.endsWith("_store")) return "shopping";
  return null;
}

export function isLodgingTypes(primaryType: string | null | undefined, types: readonly string[] = []): boolean {
  return LODGING.has(primaryType ?? "") || (!primaryType && types.some((t) => LODGING.has(t)));
}

/** Our category for a Google place. Lodging stays "other"; otherwise a category wins if ANY of its types is in the base list. */
export function categoryOfGoogleTypes(primaryType: string | null | undefined, types: readonly string[] = []): AttractionCategory {
  if (primaryType && LODGING.has(primaryType)) return "other";
  const all = new Set([primaryType, ...types]);
  const order = (Object.keys(CATEGORY_TYPES) as AttractionCategory[]).filter((c) => c !== "other");
  for (const c of order) if (CATEGORY_TYPES[c].some((t) => all.has(t))) return c;
  for (const c of order) if (ADDED_TYPES[c]?.some((t) => all.has(t))) return c;
  for (const t of all) {
    const extra = t ? suffixCategory(t) : null;
    if (extra) return extra;
  }
  return "other";
}

type Lang = "he" | "en";

const TYPE_NAMES: Record<string, { he: string; en: string }> = {
  lodging: { he: "מלון", en: "Hotel" },
  hotel: { he: "מלון", en: "Hotel" },
  resort_hotel: { he: "אתר נופש", en: "Resort" },
  extended_stay_hotel: { he: "מלון", en: "Hotel" },
  hostel: { he: "אכסניה", en: "Hostel" },
  motel: { he: "מוטל", en: "Motel" },
  guest_house: { he: "בית הארחה", en: "Guest house" },
  bed_and_breakfast: { he: "צימר", en: "Bed & breakfast" },
  inn: { he: "פונדק", en: "Inn" },
};

export interface TypeLineInput {
  category: string;
  /** Google's own main type, when known. */
  googleType?: string | null;
  /** The walker asked for this place by name. */
  asked?: boolean;
}

/**
 * The type line of a stop. Never "Other" alone: the Google type when it is known ("Hotel"), a plain kind,
 * "You asked for this" when the walker named it, otherwise "Place".
 */
export function stopTypeLine(stop: TypeLineInput, lang: Lang): string {
  const named = stop.googleType && Object.hasOwn(TYPE_NAMES, stop.googleType) ? TYPE_NAMES[stop.googleType] : undefined;
  if (named) return named[lang];
  if (stop.asked) return lang === "he" ? "ביקשת" : "You asked for this";
  return lang === "he" ? "מקום" : "Place";
}

/** The label of a walk's last stop, which is where the walker arrives, not something to visit. */
export const finishLabel = (name: string, lang: Lang): string => (lang === "he" ? `סיום: ${name}` : `Finish: ${name}`);

/** The tags a stop keeps of its Google type: the type itself, and "lodging" for somewhere to sleep. */
export function googleKindTags(googleType: string | null | undefined): Record<string, string> {
  if (!googleType || !/^[a-z_]{1,40}$/.test(googleType)) return {};
  return { googleType, ...(isLodgingTypes(googleType) ? { lodging: "1" } : {}) };
}

const ADDRESS_TYPES = new Set(["street_address", "premise", "subpremise", "route", "intersection", "plus_code", "geocode"]);

/** A place Google gives no kind (or an address kind): somewhere to arrive at. Derived once, so it outlives the raw Google types. */
export function isAddressLike(primaryType: string | null | undefined, types: readonly string[] = []): boolean {
  return categoryOfGoogleTypes(primaryType, types) === "other" && !isLodgingTypes(primaryType, types) && (!primaryType || ADDRESS_TYPES.has(primaryType));
}
