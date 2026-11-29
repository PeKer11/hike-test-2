import type { Coordinates } from "@/lib/types";
import type { AmenityKind } from "@/lib/walk/companion/companion-types";

export type ChatIntentName =
  | "find"
  | "skip"
  | "shorter"
  | "longer"
  | "set-pace"
  | "head-back"
  | "rejoin"
  | "unknown";

export interface ParsedIntent {
  intent: ChatIntentName;
  amenity?: AmenityKind;
  stopId?: string;
  /** set-pace: the speed the walker said they walk at, km/h. */
  speedKmh?: number;
}

/** A stop the walker has not visited yet. Names stay on the device unless the LLM fallback is used. */
export interface ChatStop {
  id: string;
  name: string;
  pinned: boolean;
  /** Where it is, when known: the model may look for a replacement near it. */
  coordinates?: Coordinates;
}

// English keywords match at a word start (so "cafes" works, "site" does not hit "sit"); WHOLE_WORDS
// must also end there ("loo" is not "look"). Hebrew matches whole tokens, allowing one attached
// prefix letter (ה, ב, ל, ו, מ, כ): "בקפה" is "coffee", but "אצל"/"שמים" are not "צל"/"מים".
const AMENITY_WORDS: Record<AmenityKind, string[]> = {
  drinking_water: ["water", "drink", "fountain", "thirsty", "מים", "שתיה", "שתייה", "ברזיה", "ברזייה", "צמא", "צמאה", "צמאים", "צמאות"],
  toilets: ["toilet", "restroom", "bathroom", "wc", "loo", "שירותים", "שרותים", "שירותי ציבור"],
  bench: ["bench", "sit down", "seat", "ספסל", "לשבת"],
  shade: ["shade", "shady", "צל"],
  cafe: ["cafe", "coffee", "קפה"],
  food: ["food", "eat", "hungry", "restaurant", "lunch", "snack", "falafel", "אוכל", "לאכול", "רעב", "רעבה", "רעבים", "רעבות", "מסעדה", "נשנוש", "פלאפל"],
};

// Unambiguous: always a skip.
export const SKIP_WORDS = [
  "skip", "remove", "forget", "cancel", "דלג", "דלגו", "תדלג", "תדלגו", "הסר", "תוריד", "הורד", "בטל", "וותר",
];
// "drop by a cafe", "לא רוצה ללכת עוד": only a skip when they point at a stop.
const WEAK_SKIP_WORDS = ["drop", "dont want", "do not want", "no need", "לא רוצה", "אין צורך"];
const STOP_REF = ["stop", "place", "עצירה", "תחנה"];
const WHOLE_WORDS = new Set(["loo", "wc"]);
const HEAD_BACK_WORDS = [
  "head back", "go back", "take me back", "lead me back", "back to the start", "back to start",
  "wrap up", "finish now", "end the walk", "go home", "where i started", "where we started",
  "חזור", "נחזור", "תחזור", "חזרה", "תחזיר", "להחזיר", "לסיים", "נסיים", "הביתה",
];
// "Back to the route" is getting onto the line again, not heading to the start. It needs a back word and a route
// word, and no word about the start or home ("take me back to the start of the route" stays a head-back).
const BACK_WORDS = ["back", "return", "חזור", "נחזור", "תחזור", "חזרה", "תחזיר", "להחזיר"];
const ROUTE_WORDS = ["route", "path", "track", "מסלול"];
const START_WORDS = ["start", "begin", "home", "car", "התחלה", "הביתה", "רכב"];
const SHORTER_WORDS = [
  "shorter", "shorten", "cut it short", "too long", "less time", "tired", "exhausted",
  "קצר", "קצרה", "קצרים", "קצרות", "לקצר", "פחות זמן", "עייף", "עייפה", "עייפים", "עייפות", "מתיש",
  "ארוך מדי", "ארוך מידי", "ארוכה מדי", "ארוכה מידי",
];
/** Hebrew verbs that ask to add something; the edit-command check and the "longer" intent share them. */
export const ADD_WORDS_HE = [
  "תוסיף", "תוסיפי", "תוסיפו", "הוסף", "הוסיפי", "הוסיפו", "להוסיף", "תכניס", "תכניסי", "תכניסו", "תשים", "תשימי", "תשימו",
];
const LONGER_WORDS = [
  "longer", "extend", "add a stop", "add stop", "another stop", "more time", "more stops", "add more",
  "ארוך יותר", "יותר ארוך", "ארוכה יותר", "יותר ארוכה", "להאריך", "עוד עצירה", "עוד תחנה", "עוד זמן", ...ADD_WORDS_HE,
];

// Words that carry no stop identity; what is left after removing them is a stop name or nothing.
const FILLER = new Set([
  "the", "a", "an", "it", "this", "that", "next", "stop", "place", "please", "me", "my", "one", "now",
  "let", "lets", "s", "just", "ok", "on", "את", "על", "זה", "בוא", "בואו", "זאת", "הזאת", "הזה", "הבאה", "הבא", "עצירה", "תחנה", "העצירה", "התחנה", "בבקשה", "אותה", "אותו", "נא",
]);

const HEBREW = /[֐-׿]/;
// Hebrew verb stems take tense/person letters (תדלג, נקצר, לוותר, דלגו); nouns only take one article/preposition prefix.
const VERB_STEMS = new Set(["דלג", "קצר", "חזור", "וותר"]);

function wordRegex(word: string, flags = ""): RegExp {
  const body = word.replace(/ /g, "\\s+");
  if (HEBREW.test(word)) {
    const verb = VERB_STEMS.has(word);
    const pre = verb ? "[תנילוי]?" : "[בלהומכ]?";
    const suf = verb ? "[וי]?" : "";
    return new RegExp(`(^|[^\\p{L}])${pre}${body}${suf}(?![\\p{L}])`, `u${flags}`);
  }
  return new RegExp(`(^|[^a-z])${body}[a-z]*`, flags);
}

const KM_UNIT = "(?:kilomet(?:er|re)s?|km|קילומטרים|קילומטר|קמ)";
const M_UNIT = "(?:meters?|metres?|מטרים|מטר|m|מ)";
const NOT_MORE_LETTERS = "(?![\\p{L}\\/])";
const RADIUS_MIN_M = 100;
const RADIUS_MAX_M = 3000;

/**
 * A distance the walker asked for ("חצי ק״מ", "עד 300 מטר", "within 2 km") in metres, clamped to 100-3000, or null.
 * A speed ("5 קמ״ש", "5 km/h") is not a radius.
 */
export function radiusFromText(rawText: string): number | null {
  const t = normalize(rawText);
  const clamp = (m: number) => Math.min(RADIUS_MAX_M, Math.max(RADIUS_MIN_M, Math.round(m)));
  if (new RegExp(`(?:^|[^\\p{L}])(?:חצי|half(?: an?)?)\\s*${KM_UNIT}${NOT_MORE_LETTERS}`, "u").test(t)) return 500;
  const km = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${KM_UNIT}${NOT_MORE_LETTERS}`, "u").exec(t);
  if (km) return clamp(Number(km[1].replace(",", ".")) * 1000);
  const m = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${M_UNIT}${NOT_MORE_LETTERS}`, "u").exec(t);
  if (m) return clamp(Number(m[1].replace(",", ".")));
  if (new RegExp(`(?:^|[^\\p{L}])(?:עד|within|up to)\\s+(?:a\\s+)?${KM_UNIT}${NOT_MORE_LETTERS}`, "u").test(t)) return 1000;
  return null;
}

export function normalize(text: string): string {
  return text.toLowerCase().replace(/['’`"״׳]/g, "").replace(/\s+/g, " ").trim();
}

function hasWord(text: string, word: string): boolean {
  const body = word.replace(/ /g, "\\s+");
  if (HEBREW.test(word)) return wordRegex(word).test(text);
  const end = WHOLE_WORDS.has(word) ? "s?([^a-z]|$)" : "";
  return new RegExp(`(^|[^a-z])${body}${end}`).test(text);
}

export const hasAny = (text: string, words: string[]) => words.some((w) => hasWord(text, w));

function amenityIn(text: string): AmenityKind | undefined {
  for (const kind of Object.keys(AMENITY_WORDS) as AmenityKind[]) {
    if (hasAny(text, AMENITY_WORDS[kind])) return kind;
  }
  return undefined;
}

/** The first remaining stop, or the stop the walker named, or nothing when the words do not say. */
function skipTarget(text: string, stops: ChatStop[], needsRef = false): string | undefined {
  if (stops.length === 0) return undefined;
  let rest = text;
  // Longest first, so "תדלג" goes whole and does not leave a stray "ת" behind.
  for (const w of [...SKIP_WORDS, ...WEAK_SKIP_WORDS].sort((a, b) => b.length - a.length)) {
    rest = rest.replace(wordRegex(w, "g"), " ");
  }
  const tokens = rest.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= (HEBREW.test(t) ? 2 : 1) && !FILLER.has(t));
  // "drop by a cafe" is a cafe search: for a weak skip, an amenity word is not a stop name.
  const nameTokens = needsRef ? tokens.filter((t) => !amenityIn(t)) : tokens;
  for (const stop of stops) {
    const name = normalize(stop.name);
    if (name.length < 3) continue;
    if (text.includes(name)) return stop.id;
    if (nameTokens.some((t) => t.length >= 3 && (name.includes(t) || t.includes(name)))) return stop.id;
  }
  // "skip", "skip this", "skip the next one": the first stop ahead. Any other word means a name we could not match.
  return tokens.length === 0 && (!needsRef || hasAny(text, STOP_REF)) ? stops[0].id : undefined;
}

const SPEED_UNIT = "(?:km\\s*\\/\\s*h|kmh|kph|km per hour|kilomet(?:er|re)s? per hour|קמש|קמ ש|קילומטר לשעה|קילומטרים לשעה)";
const SPEED_BEFORE = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${SPEED_UNIT}(?![a-z\\p{L}])`, "u");
const SPEED_AFTER = new RegExp(`(?:^|[^\\p{L}])${SPEED_UNIT}\\s*(\\d+(?:[.,]\\d+)?)`, "u");
const MIN_SPEED_KMH = 1.5;
const MAX_SPEED_KMH = 8;

/** "I walk 4 km/h", "אני הולך 3 קמש": the stated walking speed, or undefined when out of the human range. */
export function speedFromText(text: string): number | undefined {
  const m = SPEED_BEFORE.exec(text) ?? SPEED_AFTER.exec(text);
  if (!m) return undefined;
  const v = Number(m[1].replace(",", "."));
  return v >= MIN_SPEED_KMH && v <= MAX_SPEED_KMH ? v : undefined;
}

/**
 * Keyword intent for the walk chat. No network, no model. Precedence when a
 * sentence has several: skip > find > rejoin ("back to the route") > head-back > shorter > longer.
 * `stops` are the stops still ahead, in walk order.
 */
export function parseIntent(rawText: string, stops: ChatStop[]): ParsedIntent {
  const text = normalize(rawText);
  if (!text) return { intent: "unknown" };

  if (hasAny(text, SKIP_WORDS)) {
    const stopId = skipTarget(text, stops);
    return stopId ? { intent: "skip", stopId } : { intent: "skip" };
  }
  if (hasAny(text, WEAK_SKIP_WORDS)) {
    const stopId = skipTarget(text, stops, true);
    if (stopId) return { intent: "skip", stopId };
    if (hasAny(text, STOP_REF)) return { intent: "skip" };
  }
  // A stated speed is checked before shorter/longer: "too long, I walk 3 km/h" is a pace, not a cut.
  const speedKmh = speedFromText(text);
  if (speedKmh !== undefined) return { intent: "set-pace", speedKmh };
  const amenity = amenityIn(text);
  if (amenity) return { intent: "find", amenity };
  if (hasAny(text, BACK_WORDS) && hasAny(text, ROUTE_WORDS) && !hasAny(text, START_WORDS)) return { intent: "rejoin" };
  if (hasAny(text, HEAD_BACK_WORDS)) return { intent: "head-back" };
  if (hasAny(text, SHORTER_WORDS)) return { intent: "shorter" };
  if (hasAny(text, LONGER_WORDS)) return { intent: "longer" };
  return { intent: "unknown" };
}
