/**
 * The walker's chosen attraction types: remembered, given much higher priority than other places, and absolute only
 * when the walker switched "only" on or wrote it. See docs/ATTRACTION-PREFS-PLAN-2026-12-01.md.
 *
 * Food keeps its own sub-kinds and rules in `theme.ts` (`params.theme`); this module says which types lead the walk.
 */
import type { AttractionCategory } from "@/lib/types";
import { asksOtherKinds, themeFromText, THEME_KINDS, type ThemeKind, type WalkTheme } from "./theme";

export const FOCUS_TYPES = ["must_see", "food_markets", "viewpoints", "nature_parks", "hidden_gems"] as const;
export type FocusType = (typeof FOCUS_TYPES)[number];

export interface WalkFocus {
  types: FocusType[];
  /** true: only these types may be stops. false: they lead, other places may fill a free slot. */
  strict: boolean;
  from: "memory" | "chip" | "words";
  /** The walker switched the types off for this chat: the remembered ones are not brought back. */
  off?: true;
  /** What was remembered when this chat took its types: a later change in the preferences then reaches the chat. */
  seen?: string;
}

export const memorySignature = (types: FocusType[], strict: boolean): string => `${strict ? "only" : "lead"}:${types.join(",")}`;

/** The app's own chip after a walk that "only my types" left short. */
export const ALLOW_OTHERS = { he: "לאפשר גם סוגים אחרים הפעם", en: "Allow other kinds this time" } as const;
export const isAllowOthers = (message: string): boolean => message.trim() === ALLOW_OTHERS.he || message.trim() === ALLOW_OTHERS.en;

/** Said once, the first time the chosen types are remembered. */
export const FOCUS_SAVED_LINE = {
  he: "אזכור את סוגי האטרקציות לפעם הבאה; אפשר לשנות בהעדפות.",
  en: "I will remember these attraction types for next time; you can change them in preferences.",
} as const;

const NAMES: Record<FocusType, { he: string; en: string }> = {
  must_see: { he: "אתרי חובה", en: "Must-see" },
  food_markets: { he: "אוכל ושווקים", en: "Food & markets" },
  viewpoints: { he: "תצפיות ונוף", en: "Viewpoints" },
  nature_parks: { he: "טבע ופארקים", en: "Nature & parks" },
  hidden_gems: { he: "פינות נסתרות", en: "Hidden gems" },
};

export const focusName = (type: FocusType, hebrew: boolean): string => NAMES[type][hebrew ? "he" : "en"];
export const focusNames = (types: FocusType[], hebrew: boolean): string => types.map((t) => focusName(t, hebrew)).join(", ");

/** Known ids, once each, in the order given. */
export function cleanFocusTypes(raw: unknown): FocusType[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is FocusType => (FOCUS_TYPES as readonly unknown[]).includes(x)))];
}

export function cleanFocus(raw: unknown): WalkFocus | undefined {
  const f = raw as Partial<WalkFocus> | undefined;
  if (!f || typeof f !== "object") return undefined;
  const types = cleanFocusTypes(f.types);
  if (!types.length && f.off !== true) return undefined;
  const from = f.from === "memory" || f.from === "chip" ? f.from : "words";
  return { types, strict: f.strict === true, from, ...(f.off === true ? { off: true as const } : {}), ...(typeof f.seen === "string" ? { seen: f.seen.slice(0, 120) } : {}) };
}

/** The types that lead this walk. A chat that only has a food theme (an older one) counts as food. */
export function activeFocus(params: { focus?: WalkFocus; theme?: WalkTheme }): WalkFocus | null {
  if (params.focus) return params.focus.off || !params.focus.types.length ? null : params.focus;
  return params.theme ? { types: ["food_markets"], strict: params.theme.only, from: "words" } : null;
}

/** Which of the chosen types a place is. Food is judged by the theme's kinds, the rest by the tag set when it was found. */
export function matchedTypes(
  c: { focus?: FocusType[]; themeKind?: ThemeKind; category?: string; rating?: number; ratingCount?: number },
  params: { focus?: WalkFocus; theme?: WalkTheme },
): FocusType[] {
  const kinds = params.theme?.kinds ?? THEME_KINDS;
  return (activeFocus(params)?.types ?? []).filter((t) => {
    if (t === "food_markets") return c.themeKind !== undefined && kinds.includes(c.themeKind);
    // A gem is judged from the rating each time (and so goes away with it), never stored on the place.
    if (t === "hidden_gems") return c.themeKind === undefined && c.category !== "food" && c.category !== "shopping" && (Boolean(c.focus?.includes("hidden_gems")) || isGem(c));
    return Boolean(c.focus?.includes(t));
  });
}

/** How many of a walk's K stops must be of the chosen types: at least two of every three. */
export const minFocus = (k: number): number => Math.ceil((2 * k) / 3);

/** A chosen type's rating bonus when two sets are otherwise equal. */
export const FOCUS_RATING_BONUS = 0.5;

/** Google Table A types. `outdoor` is one search that serves nature and viewpoints together. */
export const FOCUS_SEARCH: Record<"must_see" | "viewpoints" | "nature_parks", { include: string[]; excludePrimary: string[]; core: string[] }> = {
  must_see: {
    include: ["tourist_attraction", "historical_landmark", "historical_place", "cultural_landmark", "monument", "museum"],
    excludePrimary: ["shopping_mall", "hotel", "lodging", "supermarket"],
    core: ["tourist_attraction", "museum"],
  },
  viewpoints: { include: ["observation_deck", "scenic_spot", "beach", "mountain_peak"], excludePrimary: [], core: ["observation_deck"] },
  nature_parks: {
    include: ["park", "city_park", "garden", "botanical_garden", "national_park", "state_park", "nature_preserve", "hiking_area", "wildlife_refuge", "woods"],
    excludePrimary: ["dog_park", "skateboard_park", "playground", "cycling_park", "water_park", "amusement_park"],
    core: ["park", "national_park"],
  },
};

const VIEW_NAME = /(^|[^א-ת])ה?(תצפית|מצפה)($|[^א-ת])|\b(viewpoint|lookout|overlook)\b/i;

/** The non-food types Google's own types give a place. A "תצפית" in the name counts only from the viewpoint name search. */
export function focusOfPlace(place: { primaryType?: string | null; types?: string[]; name?: string }, fromViewSearch = false): FocusType[] {
  const primary = place.primaryType ?? "";
  const types = [primary, ...(place.types ?? [])];
  const found = (["must_see", "viewpoints", "nature_parks"] as const).filter(
    (t) => !FOCUS_SEARCH[t].excludePrimary.includes(primary) && types.some((x) => FOCUS_SEARCH[t].include.includes(x)),
  );
  if (fromViewSearch && !found.includes("viewpoints") && VIEW_NAME.test(place.name ?? "")) return [...found, "viewpoints"];
  return found;
}

/** The server's own sentence when the chosen types could not fill the walk. */
export function focusShortLine(short: { found: number; others: number; missing: FocusType[] }, focus: WalkFocus | null, hebrew: boolean): string {
  if (!focus) return "";
  const lines: string[] = [];
  if (short.missing.length) {
    const names = focusNames(short.missing, hebrew);
    lines.push(hebrew ? `לא מצאתי בסביבה מקום פתוח ומתאים מהסוג: ${names}.` : `I found no suitable open place nearby for: ${names}.`);
  }
  const count = (n: number) => (hebrew ? (n === 1 ? "מקום אחד" : `${n} מקומות`) : n === 1 ? "1 place" : `${n} places`);
  if (focus.strict && short.found && !short.others && !short.missing.length) {
    lines.push(hebrew
      ? `נכנסו רק ${count(short.found)} מהסוגים שבחרת, ולכן המסלול קצר יותר. אפשר לכבות את "רק" בהעדפות או לכתוב מה להוסיף.`
      : `Only ${count(short.found)} of your types fit, so the walk is shorter. You can turn "only" off in preferences, or say what to add.`);
  } else if (!focus.strict && short.others) {
    lines.push(hebrew
      ? `נכנסו ${count(short.found)} מהסוגים שבחרת, ולכן הוספתי ${count(short.others)} מסוג אחר.`
      : `${count(short.found)} of your types fit, so I added ${count(short.others)} of another kind.`);
  }
  return lines.join(" ");
}

const NOT_A_GEM = /restaurant|cafe|coffee|bakery|bar$|store|shop|market|supermarket|mall|hotel|lodging|gas_station|school|bank/;

/** Loved but little known: our own test, since Google has no such type. Computed each time, never stored. */
export function isGem(place: { primaryType?: string | null; rating?: number; ratingCount?: number }): boolean {
  if (place.primaryType && NOT_A_GEM.test(place.primaryType)) return false;
  return (place.rating ?? 0) >= 4.5 && (place.ratingCount ?? 0) >= 15 && (place.ratingCount ?? 0) <= 200;
}

/** The categories exclusions know, for a place found by a focus search. */
export function focusCategory(place: { primaryType?: string | null; types?: string[] }, types: FocusType[]): AttractionCategory {
  const all = [place.primaryType ?? "", ...(place.types ?? [])];
  if (all.includes("museum")) return "museum";
  if (all.some((t) => t === "park" || t === "city_park" || t === "garden" || t === "botanical_garden")) return "park";
  if (types.includes("viewpoints")) return "viewpoint";
  if (types.includes("nature_parks")) return "nature";
  return types.includes("must_see") ? "landmark" : "other";
}

/** What the app's buttons said: their types, `null` when the walker removed the pill, `undefined` when nothing. */
export function focusFromPrimary(raw: unknown): FocusType[] | null | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (!raw.length) return null;
  const types = cleanFocusTypes(raw);
  return types.length ? types : undefined;
}

const he = (words: string) => new RegExp(`(?<![א-ת])(?:ו|ה|וה|ב|ל|של)?(?:${words})(?![א-ת])`);
const TYPE_WORDS: Array<[FocusType, RegExp[]]> = [
  ["must_see", [he("אתרי חובה|אתרים מרכזיים|היסטוריה|אתרים היסטוריים"), /\b(must[- ]see|landmarks|sights|history)\b/i]],
  ["viewpoints", [he("תצפית|תצפיות|נוף|נופים"), /\b(viewpoints?|scenery|views)\b/i]],
  ["nature_parks", [he("טבע|פארקים|פארק"), /\b(nature|parks)\b/i]],
  ["hidden_gems", [he("פינות נסתרות|פינות חמד|מקומות נסתרים|פנינים נסתרות"), /\bhidden gems?\b/i]],
];
const WALK_WORDS = [he("טיול|מסלול|סיור|הליכה|סיבוב"), /\b(walk|tour|route|stroll)\b/i];
const ONLY_CUES = [he("רק|בלבד"), /\b(only|just)\b/i];
const OFF_WORDS = [he("בלי העדפות|תתעלם מההעדפות|תתעלמו מההעדפות"), /\b(ignore my preferences|no preferences)\b/i];
const NEGATION = /(?:בלי|ללא|לא רוצה|לא צריך|אין צורך|\bno\b|\bwithout\b|\bskip\b|don'?t want)[^.,;!?\n]*/gi;

/**
 * What the walker's typed words ask for in this chat: types (strict only with "רק" / "only"), "off", or null. It needs a
 * walk word, or "only", so that "is there a park nearby?" stays a question. Never saved to the walker's memory.
 */
export function focusFromText(text: string): { types: FocusType[]; strict: boolean; theme?: WalkTheme } | "off" | null {
  if (OFF_WORDS.some((r) => r.test(text))) return "off";
  const said = text.replace(NEGATION, " ");
  const only = ONLY_CUES.some((r) => r.test(said));
  const others = only || WALK_WORDS.some((r) => r.test(said)) ? TYPE_WORDS.filter(([, list]) => list.some((r) => r.test(said))).map(([t]) => t) : [];
  const food = themeFromText(text);
  const types: FocusType[] = [...(food ? ["food_markets" as const] : []), ...others];
  if (!types.length) return null;
  return { types, strict: only, ...(food ? { theme: { ...food, only } } : {}) };
}

/** True when the words ask for some kind of place that is not one of these types. */
export function asksOutside(text: string, types: FocusType[]): boolean {
  const said = text.replace(NEGATION, " ");
  if (TYPE_WORDS.some(([t, list]) => !types.includes(t) && list.some((r) => r.test(said)))) return true;
  if (types.includes("food_markets")) return asksOtherKinds(text) && !types.some((t) => t !== "food_markets");
  return themeFromText(text) !== null || /(?<![א-ת])(?:ו|ל|ב)?(?:קפה|בית קפה|מסעדה|גלידה|מוזיאון)(?![א-ת])|\b(cafe|coffee|restaurant|ice cream|museum)\b/i.test(said);
}
