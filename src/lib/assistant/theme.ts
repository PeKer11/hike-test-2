/**
 * A themed walk ("food and markets") as a rule the server enforces, the mirror of "no gardens": only places whose
 * Google type matches may be stops, and a missing kind is said, never covered with something else.
 * See docs/THEMED-FOOD-MARKETS-PLAN-2026-11-30.md.
 */

export const THEME_KINDS = ["market", "street_food", "meal", "cafe_sweets"] as const;
export type ThemeKind = (typeof THEME_KINDS)[number];

export interface WalkTheme {
  kinds: ThemeKind[];
  /** true: every stop must match. false: at least one does, the others are free. */
  only: boolean;
}

/** Google Table A types per kind. */
export const THEME_TYPES: Record<ThemeKind, string[]> = {
  market: ["market", "farmers_market", "flea_market", "food_court"],
  street_food: ["falafel_restaurant", "shawarma_restaurant", "kebab_shop", "snack_bar", "fast_food_restaurant", "sandwich_shop", "bakery", "deli"],
  cafe_sweets: ["cafe", "coffee_shop", "ice_cream_shop", "dessert_shop", "pastry_shop", "juice_shop"],
  meal: ["restaurant", "israeli_restaurant", "middle_eastern_restaurant"],
};

/** A place that is mainly one of these is never a themed stop, whatever else Google also calls it. */
export const NEVER_THEME_PRIMARY = ["shopping_mall", "supermarket", "discount_supermarket", "hypermarket", "grocery_store", "convenience_store", "plaza"];

/** The long-standing types, for the one retry when Google rejects a newer type name. */
export const CORE_TYPES: Record<ThemeKind, string[]> = { market: ["market"], street_food: ["bakery"], cafe_sweets: ["cafe"], meal: ["restaurant"] };
export const CORE_NEVER = ["shopping_mall", "supermarket", "grocery_store", "convenience_store"];

/** Minutes at a themed stop: a tasting is not a meal. */
export const ROLE_MINUTES: Record<ThemeKind, number> = { market: 30, street_food: 15, cafe_sweets: 15, meal: 45 };

export const MIN_RATING = 4.0;
export const MIN_RATING_COUNT = 10;

const MARKET_NAME = /(^|[^א-ת])ה?(שוק|שוּק)($|[^א-ת])|\b(shuk|souk|market)\b/i;

/** Which themed kind a Google place is; null when it is none. A "שוק" in the name counts only from the market name search. */
export function themeKindOf(place: { primaryType?: string | null; types?: string[]; name?: string }, fromMarketSearch = false): ThemeKind | null {
  const primary = place.primaryType ?? "";
  if (NEVER_THEME_PRIMARY.includes(primary)) return null;
  const kindOf = (type: string): ThemeKind | null => {
    // A named kind of restaurant is listed first, so "falafel_restaurant" is a tasting and not a sit-down meal.
    for (const kind of THEME_KINDS) if (THEME_TYPES[kind].includes(type)) return kind;
    return type.endsWith("_restaurant") ? "meal" : null;
  };
  const types = place.types ?? [];
  const byPrimary = primary ? kindOf(primary) : null;
  // A plain "restaurant" that Google also calls a falafel or shawarma place is a tasting.
  if (byPrimary && !(primary === "restaurant" && types.some((t) => THEME_TYPES.street_food.includes(t) && t.endsWith("_restaurant")))) return byPrimary;
  for (const kind of THEME_KINDS) if (types.some((t) => THEME_TYPES[kind].includes(t) && !(kind === "meal" && types.some((x) => kindOf(x) === "street_food")))) return kind;
  return fromMarketSearch && MARKET_NAME.test(place.name ?? "") ? "market" : null;
}

const he = (words: string) => new RegExp(`(?<![א-ת])(?:ו|ה|וה|ב|ל|של)?(?:${words})(?![א-ת])`);

const MARKET_WORDS = [he("שוק|שווקים|שוקים|בזאר"), /\b(markets?|bazaar|shuk|souk)\b/i];
const STREET_WORDS = [he("אוכל רחוב"), /\bstreet food\b/i];
// "אוכל ל…" is "will I be able to…", not food.
const FOOD_WORDS = [he("אוכל(?!\\s+ל[א-ת])|קולינרי|קולינרית|טעימות|מסעדות"), /\b(food(?!\s+court)|foodie|culinary|restaurants|tastings?)\b/i];
const WALK_WORDS = [he("טיול|מסלול|סיור|הליכה|סיבוב"), /\b(walk|tour|route|stroll)\b/i];
/** Other things a walker asks to see: with one of these, the theme is "include", not "only". */
const OTHER_WORDS = [
  he("מוזיאון|מוזיאונים|גן|גנים|פארק|פארקים|טבע|תצפית|תצפיות|נוף|ים|חוף|היסטוריה|אתרים|אתרי|גלריה|גלריות|אומנות|אמנות|כנסייה|בית כנסת|מונומנט"),
  /\b(museums?|parks?|gardens?|nature|viewpoints?|scenery|beach|sea|history|sights?|galler(?:y|ies)|art|church|synagogue|monuments?)\b/i,
];
const INCLUDE_CUES = [he("גם|קצת|עם|תוסיף|תוסיפי|תוסיפו|להוסיף|עצירה|עצירת"), /\b(with|some|also|add|a stop)\b/i];
const ONLY_CUES = [he("רק|בלבד"), /\b(only|just)\b/i];
const NEGATIONS = [he("בלי|ללא|לא רוצה|לא צריך|אין צורך"), /\b(no|without|skip|don'?t want)\b/i];

const any = (list: RegExp[], text: string) => list.some((r) => r.test(text));

/** The text with every "no X" phrase removed, so "בלי מוזיאונים" neither names a theme nor another kind. */
function withoutNegated(text: string): string {
  return text
    .split(/[.,;!?\n]+/)
    .map((part) => {
      const at = NEGATIONS.map((r) => part.search(r)).filter((i) => i >= 0);
      return at.length ? part.slice(0, Math.min(...at)) : part;
    })
    .join(". ");
}

/** True when the walker's words ask for a kind of place outside the food theme. */
export const asksOtherKinds = (text: string): boolean => any(OTHER_WORDS, withoutNegated(text));

/**
 * The theme the walker's words ask for, or null. Deliberately narrow: it needs a walk word, or food and markets
 * together, so "where can I get food?" stays an ordinary question.
 */
export function themeFromText(text: string): WalkTheme | null {
  const said = withoutNegated(text);
  const market = any(MARKET_WORDS, said);
  const street = any(STREET_WORDS, said);
  const food = !street && any(FOOD_WORDS, said);
  if (!market && !street && !food) return null;
  if (!any(WALK_WORDS, said) && !(market && (food || street))) return null;
  const kinds: ThemeKind[] = [];
  if (market) kinds.push("market");
  if (street) kinds.push("street_food");
  if (food) kinds.push("street_food", "meal", "cafe_sweets");
  const only = any(ONLY_CUES, said) || (!any(INCLUDE_CUES, said) && !any(OTHER_WORDS, said));
  return { kinds, only };
}

/** The main attraction types the app's own buttons send as data. */
const PRIMARY: Record<string, WalkTheme> = { food_markets: { kinds: [...THEME_KINDS], only: true } };

/** What the app's button said: a theme, `null` when the walker removed it, `undefined` when this message says nothing. */
export function themeFromPrimary(raw: unknown): WalkTheme | null | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (!raw.length) return null;
  const id = raw.find((x): x is string => typeof x === "string" && Object.hasOwn(PRIMARY, x));
  return id ? { ...PRIMARY[id], kinds: [...PRIMARY[id].kinds] } : undefined;
}

/** A stored theme, cut to the known kinds. */
export function cleanTheme(raw: unknown): WalkTheme | undefined {
  const t = raw as Partial<WalkTheme> | undefined;
  if (!t || !Array.isArray(t.kinds)) return undefined;
  const kinds = THEME_KINDS.filter((k) => (t.kinds as unknown[]).includes(k));
  return kinds.length ? { kinds, only: t.only === true } : undefined;
}

/** At most one sit-down meal in a walk. */
export const tooManyMeals = (stops: Array<{ themeKind?: ThemeKind }>): boolean => stops.filter((s) => s.themeKind === "meal").length > 1;

/** The same kind of food twice in a row is a bad walk; two markets in a row are fine. */
export const repeatsBackToBack = (kinds: Array<ThemeKind | undefined>): boolean => kinds.some((k, i) => i > 0 && k !== undefined && k !== "market" && kinds[i - 1] === k);

const KIND_NAMES: Record<ThemeKind, { he: string; en: string }> = {
  market: { he: "שוק", en: "a market" },
  street_food: { he: "אוכל רחוב", en: "street food" },
  meal: { he: "מסעדה", en: "a restaurant" },
  cafe_sweets: { he: "קפה או מתוקים", en: "coffee or sweets" },
};

export interface ThemeGap {
  radiusKm: number;
  /** Wanted kinds with no usable place inside the radius. Food kinds count as one: "מקום אוכל". */
  noMarket: boolean;
  noFood: boolean;
  nearestMarket?: { name: string; km: number };
}

/** The server's own sentence about what it could not find, so a missing kind is never passed over in silence. */
export function gapLine(gap: ThemeGap, hebrew: boolean): string {
  const lines: string[] = [];
  const km = Math.round(gap.radiusKm * 10) / 10;
  if (gap.noMarket) {
    const missing = hebrew ? `לא מצאתי ${KIND_NAMES.market.he} פתוח בטווח ${km} ק״מ` : `I found no open market within ${km} km`;
    const nearest = gap.nearestMarket
      ? hebrew
        ? `; הקרוב ביותר: ${gap.nearestMarket.name}, כ־${Math.round(gap.nearestMarket.km * 10) / 10} ק״מ בקו אווירי`
        : `; the nearest is ${gap.nearestMarket.name}, about ${Math.round(gap.nearestMarket.km * 10) / 10} km in a straight line`
      : "";
    lines.push(`${missing}${nearest}.`);
  }
  if (gap.noFood) lines.push(hebrew ? `לא מצאתי מקום אוכל מתאים ופתוח בטווח ${km} ק״מ.` : `I found no suitable open food place within ${km} km.`);
  return lines.join(" ");
}

export const kindName = (kind: ThemeKind, hebrew: boolean): string => KIND_NAMES[kind][hebrew ? "he" : "en"];
