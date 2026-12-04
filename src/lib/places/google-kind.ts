/**
 * What a Google place is, from its own types: our category, whether it is somewhere to sleep, and the words for a
 * stop's type line. Pure (no server code), so the chat server and the client use the same table.
 */
import type { AttractionCategory } from "@/lib/types";

/** Google types of a place to sleep. Such a place stays category "other" but is marked as lodging. */
const LODGING = new Set(["lodging", "hotel", "hostel", "resort_hotel", "motel", "guest_house", "bed_and_breakfast", "inn", "extended_stay_hotel"]);

/** Google type -> our category (the first category listed wins when a place has several types). */
const KIND_TYPES: Record<AttractionCategory, string[]> = {
  food: ["restaurant", "cafe", "coffee_shop", "bakery", "bar", "food_court"],
  nature: ["national_park", "hiking_area", "nature_preserve", "nature_reserve", "beach"],
  park: ["park", "garden"],
  museum: ["museum", "art_gallery"],
  landmark: ["tourist_attraction", "historical_landmark", "monument", "historical_place"],
  viewpoint: ["observation_deck", "scenic_spot"],
  religious: ["synagogue", "church", "mosque", "place_of_worship", "hindu_temple", "buddhist_temple"],
  shopping: ["market", "shopping_mall"],
  entertainment: ["movie_theater", "performing_arts_theater", "amusement_park"],
  other: ["tourist_attraction"],
};

/** Google names many kinds of eatery and shop with a suffix ("thai_restaurant", "book_store"). */
function extraCategory(type: string): AttractionCategory | null {
  if (type.endsWith("_restaurant")) return "food";
  if (type === "store" || type.endsWith("_store")) return "shopping";
  return null;
}

function categoryOfType(type: string): AttractionCategory | null {
  for (const [category, list] of Object.entries(KIND_TYPES) as Array<[AttractionCategory, string[]]>) {
    if (category !== "other" && list.includes(type)) return category;
  }
  return extraCategory(type);
}

export function isLodgingTypes(primaryType: string | null | undefined, types: readonly string[] = []): boolean {
  return LODGING.has(primaryType ?? "") || (!primaryType && types.some((t) => LODGING.has(t)));
}

/** Our category for a Google place: its main type first, then the others. Lodging stays "other". */
export function categoryOfGoogleTypes(primaryType: string | null | undefined, types: readonly string[] = []): AttractionCategory {
  if (primaryType) {
    if (LODGING.has(primaryType)) return "other";
    const main = categoryOfType(primaryType);
    if (main) return main;
  }
  for (const category of Object.keys(KIND_TYPES) as AttractionCategory[]) {
    if (category === "other") continue;
    if (types.some((t) => KIND_TYPES[category].includes(t))) return category;
  }
  for (const t of types) {
    const extra = extraCategory(t);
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

const CATEGORY_NAMES: Record<Exclude<AttractionCategory, "other">, { he: string; en: string }> = {
  landmark: { he: "אתר", en: "Landmark" },
  museum: { he: "מוזיאון", en: "Museum" },
  park: { he: "פארק", en: "Park" },
  food: { he: "אוכל ושתייה", en: "Food & drink" },
  viewpoint: { he: "תצפית", en: "Viewpoint" },
  religious: { he: "אתר פולחן", en: "Place of worship" },
  shopping: { he: "קניות", en: "Shop" },
  entertainment: { he: "בילוי", en: "Entertainment" },
  nature: { he: "טבע", en: "Nature" },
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
  const kind = Object.hasOwn(CATEGORY_NAMES, stop.category) ? CATEGORY_NAMES[stop.category as keyof typeof CATEGORY_NAMES] : undefined;
  if (kind) return kind[lang];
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
