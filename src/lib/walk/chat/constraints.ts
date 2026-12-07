import type { AttractionCategory } from "@/lib/types";
import type { PlanOp } from "@/lib/walk/plan-state";

/**
 * The walker's hard constraints, read on the device before any model sees the words (the pattern of
 * radiusFromText / requestedAddCount): a time limit, a loop, a kind of place they do not want, "the same places".
 * Conservative on purpose: a missed phrase goes to the model, a false hit would change the walk.
 */

const clean = (text: string) => ` ${text.toLowerCase().replace(/['’`"״׳?!.,;:]/g, " ").replace(/-/g, " ").replace(/\s+/g, " ").trim()} `;

/** Hebrew words may carry one prefix letter (ב, ל, ה, ו, ש, מ, כ): "בחצי שעה", "לגן". */
const he = (w: string) => `(?<![\\p{L}\\d])[בלהושמכ]?${w}(?![\\p{L}\\d])`;
const en = (w: string) => `(?<![\\p{L}\\d])${w}(?![\\p{L}\\d])`;

const DURATIONS: Array<[RegExp, (m: RegExpExecArray) => number]> = [
  [new RegExp(he("שעתיים וחצי"), "u"), () => 150],
  [new RegExp(he("שעה וחצי"), "u"), () => 90],
  [new RegExp(he("שלושת רבעי שעה"), "u"), () => 45],
  [new RegExp(he("שעתיים"), "u"), () => 120],
  [new RegExp(he("חצי שעה"), "u"), () => 30],
  [new RegExp(he("רבע שעה"), "u"), () => 15],
  [/(\d+(?:[.,]\d+)?)\s*(?:שעות|שעה|שע)(?![\p{L}\d])/u, (m) => Number(m[1].replace(",", ".")) * 60],
  [/(\d+)\s*(?:דקות|דקה|דק)(?![\p{L}\d])/u, (m) => Number(m[1])],
  [new RegExp(en("(?:an? |one )?hour and a half"), "u"), () => 90],
  [new RegExp(en("half (?:an? )?hour"), "u"), () => 30],
  [new RegExp(en("(?:a )?quarter (?:of an )?hour"), "u"), () => 15],
  [new RegExp(en("two hours"), "u"), () => 120],
  [/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?![\p{L}\d])/u, (m) => Number(m[1]) * 60],
  [/(\d+)\s*(?:minutes?|mins?)(?![\p{L}\d])/u, (m) => Number(m[1])],
  [new RegExp(en("(?:an|one) hour"), "u"), () => 60],
  [new RegExp(he("שעה"), "u"), () => 60],
];

/** Words that make a duration a limit ("I have", "only", "within"), not a question ("what time"). */
const BUDGET_CUE = new RegExp(
  [
    ...["יש לי", "נשאר לי", "נשארה לי", "נשארו לי", "רק", "עד", "תוך", "בתוך", "במשך", "מקסימום", "לא יותר מ", "בסך הכל", "סהכ", "בערך"].map((w) => `(?<![\\p{L}])${w}`),
    ...["i have", "i ve got", "ive got", "i got", "only", "within", "max", "no more than", "left", "for about", "about"].map(en),
  ].join("|"),
  "u",
);

/** "I need / want / make it", which make a duration a limit only when the duration comes right after. */
const WANT_CUE = /(?<![\p{L}])(?:צריך|צריכה|צריכים|רוצה|רוצים|בא לי|באלי|need|want|make it)(?: (?:a|an|just|רק))?$/u;
const TIME_QUESTION = /(?<![\p{L}])(?:[בלהושמכ]?(?:איזו|איזה)|ו?מתי|what time|when)(?![\p{L}])/u;

/** A stated time limit in minutes ("יש לי חצי שעה", "20 דק׳", "half an hour"), or null. */
export function budgetFromText(text: string): number | null {
  const t = clean(text);
  for (const [re, minutes] of DURATIONS) {
    const m = re.exec(t);
    if (!m) continue;
    const value = minutes(m);
    if (!Number.isFinite(value) || value <= 0 || value > 600) return null;
    // The duration alone ("חצי שעה") or with a limit word; "באיזו שעה נסגר" is a question about a time, not a limit.
    // A loop or "the same places" said with it are about the route, not another meaning of the duration.
    const rest = [...LOOP_ON, ...KEEP_SAME].reduce((left, w) => left.replace(new RegExp(w, "gu"), " "), t.replace(m[0], " ")).replace(/[^\p{L}\d]+/gu, "");
    const wanted = !TIME_QUESTION.test(t) && WANT_CUE.test(t.slice(0, m.index).trim());
    return BUDGET_CUE.test(t) || wanted || rest.length === 0 ? Math.round(value) : null;
  }
  return null;
}

const START_PLACES = "אותו מקום|אותה נקודה|אותו המקום|נקודת ההתחלה|מקום ש(?:ה)?תחלתי|מקום שהתחלנו|איפה ש(?:ה)?תחלתי|איפה שהתחלנו";

/** Words that name a loop outright: a loop whenever they are said, walking or not. */
const LOOP_WORDS = [...["מעגלי", "מעגלית", "מעגל", "סיבוב"].map(he), ...["loop", "circular", "round trip", "roundtrip"].map(en)];
/**
 * The route is the subject, the verb is future, the place is the start: "שהמסלול יחזור לאותו מקום שהתחלתי". Also a loop
 * walking or not. "תחזיר אותי / קח אותי להתחלה" (head back now) has none of these verbs; the prefix is required, so a
 * bare "חזור להתחלה" is "head back now".
 */
const ROUTE_RETURNS = [
  `(?<![\\p{L}\\d])(?:ש?יחזור|שתחזור|ש?(?:י|ת)סתיים|ש?(?:יי|תי|י|ת)גמר) (?:ל|ב|אל )?(?:${START_PLACES}|התחלה)(?![\\p{L}\\d])`,
  en("(?:route|walk|it)(?: (?:should|will|that|to))* (?:comes? back|ends?|returns?|finish(?:es)?)(?: (?:back|to|at|up))* (?:where (?:i|we) started|(?:the )?start)"),
];
/**
 * While planning, more ways to say it. During a walk these mostly mean "take me back now" ("אפשר לחזור לנקודת
 * ההתחלה?"), so there they are not read as a loop.
 */
const PLANNING_LOOP = [
  ...["לסיים בהתחלה", "לסיים בנקודת ההתחלה", "ולחזור להתחלה", "בסוף לחזור להתחלה", "לחזור לנקודת ההתחלה", "לחזור לאותה נקודה"].map(he),
  ...["back where i started", "end where i started", "end at the start", "back to the start at the end", "back to where i started", "back to where we started", "end where we started", "finish where i started", "finish where we started"].map(en),
  // "לחזור להתחלה" alone may mean "head back now": the infinitive needs the start said in full.
  `(?<![\\p{L}\\d])(?:להסתיים (?:ל|ב|אל )?(?:${START_PLACES}|התחלה)|(?:לחזור|לסיים) (?:ל|ב|אל )?(?:${START_PLACES}))(?![\\p{L}\\d])`,
];
const LOOP_ON = [...LOOP_WORDS, ...ROUTE_RETURNS, ...PLANNING_LOOP];
/** Tired, enough, now, take me: the walker wants to head back, however the rest is worded. */
const HEADING_NOW = [
  `(?<![\\p{L}])ו?(?:עכשיו|עייף|עייפה|עייפים|עייפות|עייפתי|די|מספיק)(?![\\p{L}])`,
  ...["now", "tired", "enough", "take me", "take us"].map(en),
];
export const headingBackNow = (text: string): boolean => HEADING_NOW.some((w) => new RegExp(w, "u").test(clean(text)));
const LOOP_OFF = [...["לא מעגלי", "לא מעגל", "בלי מעגל", "לא צריך לחזור"].map(he), ...["not a loop", "no loop", "not circular", "one way"].map(en)];

/**
 * "Make it a loop" → true, "not a loop" → false, nothing said → null. `walking`: during a walk only a loop word, or
 * (with no "now / tired / enough / take me") the route as the subject, makes a loop.
 */
export function loopFromText(text: string, { walking = false }: { walking?: boolean } = {}): boolean | null {
  const t = clean(text);
  const any = (list: string[]) => list.some((w) => new RegExp(w, "u").test(t));
  if (any(LOOP_OFF)) return false;
  if (!walking) return any(LOOP_ON) ? true : null;
  return any(LOOP_WORDS) || (!headingBackNow(text) && any(ROUTE_RETURNS)) ? true : null;
}

const RETRACE = [
  ...["הלוך וחזור", "הלוך ושוב", "אותו רחוב", "אותה דרך"].map(he),
  ...["same street", "same way back", "out and back", "retrace", "retracing"].map(en),
];
const NEGATION = [...["לא", "ולא", "שלא", "בלי", "ובלי", "ללא"], ...["not", "no", "don t", "dont", "without", "avoid", "never"]];
/** The only words that may stand between the refusal and the retracing: wanting, and the verb of going. */
const BETWEEN = [
  "על דרך פעמיים make me",
  "רוצה רוצים אבל ללכת לחזור לעבור לצעוד לשוב לעשות שוב נלך נחזור אלך אחזור שנלך שנחזור לי בא אני אנחנו צריך מעוניין מעוניינת את כל עוד גם",
  "want wanna would like to walk walking go going come coming back return returning take taking do doing the a an on along down up by my our i we have again",
]
  .join(" ")
  .split(" ");
/** The refusal governs the retracing: right before it, or before its verb. "I don't mind, same way back" is not one. */
// A "no" followed at once by "but" or "I" answers something else ("no, I want the same way back" without the comma).
const REFUSED_RETRACE = `(?<![\\p{L}])(?:${NEGATION.join("|")})(?![\\p{L}])(?! (?:אבל|אני|אנחנו|i|we)(?![\\p{L}]))(?: (?:${BETWEEN.join("|")})(?![\\p{L}]))* (?:${RETRACE.join("|")})`;

/**
 * "Not the same street there and back": a refusal of the retracing itself, in one clause. Either alone ("it was fun
 * there and back", "I'm not sure, we can go back the same way") says nothing about the route.
 */
export function noRetraceFromText(text: string): boolean {
  const refused = new RegExp(REFUSED_RETRACE, "u");
  return text.split(/[,.;:!?\n]+/).some((clause) => refused.test(clean(clause)));
}

const KEEP_SAME = [
  ...["אותם מקומות", "אותן מקומות", "אותם המקומות", "אותן עצירות", "אותן התחנות", "אותן תחנות", "אותו מסלול", "אותן נקודות"].map(he),
  ...["same places", "same stops", "the same ones", "same route", "keep the stops", "same spots"].map(en),
];

/** "The same places as before" (keep the stops, change only how). */
export function keepSameFromText(text: string): boolean {
  const t = clean(text);
  return KEEP_SAME.some((w) => new RegExp(w, "u").test(t));
}

/** Words that add nothing to a message about time: who, "now", "the walk should be". */
const TIME_FILLER = new Set(
  [
    "אני אנחנו לי לנו עכשיו רק אבל גם את אז כבר היום זה יש עוד עד תוך בתוך במשך בערך מקסימום בסך הכל סהכ נשאר נשארה נשארו לא יותר מ",
    "צריך צריכה צריכים רוצה רוצים בא באלי בבקשה אפשר תעשה תעשו תבנה שיהיה שתהיה יהיה תהיה של ללכת",
    "מסלול המסלול שהמסלול טיול הטיול שהטיול הליכה ההליכה שההליכה",
    "i we m im ve s it a an the to just now please make need want have got only for about within max no more than left",
    "route walk trip be should can you my and in of as before",
  ]
    .join(" ")
    .split(" "),
);

/**
 * The minutes, when the time is all the message says (a loop or "the same places" may come with it): such a message
 * needs no model, the walk's own stops are re-timed. Anything else in it ("add a kiosk", "no gardens") gives null.
 */
export function durationOnlyFromText(text: string): number | null {
  const minutes = budgetFromText(text);
  if (minutes === null || excludedCategoriesFromText(text).length > 0) return null;
  let t = clean(text);
  const duration = DURATIONS.map(([re]) => re.exec(t)).find((m) => m !== null);
  if (duration) t = t.replace(duration[0], " ");
  const routeWords = [...(noRetraceFromText(text) ? [REFUSED_RETRACE, ...RETRACE] : []), ...LOOP_ON, ...KEEP_SAME];
  for (const w of routeWords) t = t.replace(new RegExp(w, "gu"), " ");
  const rest = t.split(/[^\p{L}\d]+/u).filter((w) => w && !TIME_FILLER.has(w) && !TIME_FILLER.has(w.replace(/^ו/u, "")) && w !== "ו");
  return rest.length === 0 ? minutes : null;
}

/** Words that add nothing to a message about the route's shape (beyond the time filler). */
const SHAPE_FILLER = new Set(["פעמיים", "twice", "הוא", "היא", "שזה", "שיהיה", "יהיה", "שהוא", "יותר", "בבקשה", "it", "is", "be", "like", "that"]);

/**
 * The route's shape in the walker's words: a loop (only when loop words are said), and no street twice (a loop implies
 * it; said alone it asks for nothing about the end). `only` when the message says nothing else ("עכשיו אני רוצה שיהיה מעגלי"): such a message needs no model, the chosen stops are re-routed.
 */
export function routeShapeFromText(text: string, { walking = false }: { walking?: boolean } = {}): { loop: boolean | null; noRepeat: boolean; only: boolean } {
  const noRetrace = noRetraceFromText(text);
  const loop = loopFromText(text, { walking });
  const noRepeat = noRetrace || loop === true;
  if (!noRepeat || budgetFromText(text) !== null || excludedCategoriesFromText(text).length > 0) return { loop, noRepeat, only: false };
  let t = clean(text);
  for (const w of [...(noRetrace ? [REFUSED_RETRACE, ...RETRACE] : []), ...LOOP_ON]) t = t.replace(new RegExp(w, "gu"), " ");
  const rest = t.split(/[^\p{L}\d]+/u).filter((w) => w && !TIME_FILLER.has(w) && !SHAPE_FILLER.has(w) && !TIME_FILLER.has(w.replace(/^ו/u, "")) && w !== "ו");
  return { loop, noRepeat, only: rest.length === 0 };
}

const LEXICON: Record<string, AttractionCategory> = {
  גן: "park", גנים: "park", גינה: "park", גינות: "park", פארק: "park", פארקים: "park",
  טבע: "nature",
  מוזיאון: "museum", מוזיאונים: "museum",
  קפה: "food", אוכל: "food", מסעדה: "food", מסעדות: "food", "בית קפה": "food", "בתי קפה": "food",
  garden: "park", gardens: "park", park: "park", parks: "park",
  nature: "nature",
  museum: "museum", museums: "museum",
  cafe: "food", cafes: "food", café: "food", coffee: "food", food: "food", restaurant: "food", restaurants: "food",
};
/** Plural or mass words are always a kind of place, never part of a name. */
const ALWAYS_KIND = new Set(["גנים", "גינות", "פארקים", "מוזיאונים", "מסעדות", "אוכל", "טבע", "gardens", "parks", "museums", "restaurants", "cafes", "food", "nature"]);
/** Words after a kind that do not make it a name: "לא בא לי גן בעצם". */
const FILLER = new Set(["בעצם", "היום", "עכשיו", "יותר", "נוסף", "נוספת", "אחר", "אחרת", "כזה", "כזאת", "שוב", "בכלל", "עוד", "אבל", "תודה", "please", "anymore", "today", "now", "again", "thanks", "though", "either", "or", "and", "please"]);
const NEGATIONS_HE = ["לא בא לי", "לא באלי", "לא רוצה", "לא רוצים", "בלי", "אין לי כוח ל", "לא מתחשק לי", "לא צריך", "די עם", "מספיק עם", "לא עוד"];
const NEGATIONS_EN = ["no", "not a", "not an", "not any", "don t want", "dont want", "do not want", "without", "no more", "not into", "skip the", "skip"];
const SKIPPABLE = new Set(["ללכת", "לראות", "לבקר", "להיכנס", "עוד", "שוב", "go", "to", "see", "visit", "any", "more", "want", "another"]);
const PREFIX = /^[בלהושמכ](?=\p{L}{2})/u;

function kindAt(tokens: string[], raw: string[], i: number): { category: AttractionCategory; used: number } | null {
  if (tokens[i] === undefined) return null;
  const two = `${tokens[i]} ${tokens[i + 1]}`;
  if (tokens[i + 1] !== undefined && LEXICON[two]) return { category: LEXICON[two], used: 2 };
  let word = tokens[i];
  if (!LEXICON[word] && PREFIX.test(word) && LEXICON[word.replace(PREFIX, "")]) word = word.replace(PREFIX, "");
  // English "a / the / any / more" before the kind.
  if (["a", "an", "the", "any", "more", "another"].includes(word)) {
    const next = kindAt(tokens, raw, i + 1);
    return next ? { category: next.category, used: next.used + 1 } : null;
  }
  const category = LEXICON[word];
  if (!category) return null;
  // A capitalised English word is a name ("Rose Garden").
  if (/^\p{Lu}/u.test(raw[i] ?? "")) return null;
  return { category, used: 1 };
}

/**
 * Kinds of place the walker said they do not want ("לא בא לי גן", "בלי מוזיאונים", "no parks"). Only after a
 * negation, and a kind followed by a name ("גן העיר") is a place, not a kind.
 */
export function excludedCategoriesFromText(text: string): AttractionCategory[] {
  const t = clean(text).trim();
  const tokens = t.split(" ");
  const raw = text.replace(/['’`"״׳?!.,;:-]/g, " ").split(/\s+/).filter(Boolean);
  const found: AttractionCategory[] = [];
  const negationEnds: number[] = [];
  for (const phrase of [...NEGATIONS_HE, ...NEGATIONS_EN]) {
    const words = phrase.split(" ");
    for (let i = 0; i + words.length <= tokens.length; i += 1) {
      const head = words.slice(0, -1).every((w, k) => tokens[i + k] === w);
      const last = words[words.length - 1];
      const tok = tokens[i + words.length - 1];
      if (!head) continue;
      // "אין לי כוח ל" glues to the next word ("לגנים"): the prefix ל is stripped by kindAt.
      if (tok === last) negationEnds.push(i + words.length);
    }
  }
  for (const start of negationEnds) {
    for (let i = start; i < Math.min(tokens.length, start + 5); ) {
      const kind = kindAt(tokens, raw, i);
      if (!kind) {
        // Only "go / see / more" may stand between the negation and the kind: "no, take me to the park" is not one.
        if (!SKIPPABLE.has(tokens[i])) break;
        i += 1;
        continue;
      }
      const word = tokens[i + kind.used - 1].replace(PREFIX, "");
      const next = (tokens[i + kind.used] ?? "").replace(/^ו/u, "");
      const isName = !ALWAYS_KIND.has(word) && !ALWAYS_KIND.has(tokens[i + kind.used - 1]) && next !== "" && !FILLER.has(next) && !LEXICON[next] && !LEXICON[next.replace(PREFIX, "")];
      if (!isName && !found.includes(kind.category)) found.push(kind.category);
      i += kind.used;
      // "בלי גנים ומוזיאונים": a list goes on through "ו" / "and" / "or".
      if (next && (LEXICON[next] || LEXICON[next.replace(PREFIX, "")] || next === "and" || next === "or")) continue;
      break;
    }
  }
  return found;
}

/** Everything the words of a walker mid-walk state, as plan ops (applied to the walk's plan state; P4 also sends them to the server). */
export function opsFromText(text: string): PlanOp[] {
  const ops: PlanOp[] = [];
  const minutes = budgetFromText(text);
  if (minutes !== null) ops.push({ op: "set_budget", minutes });
  if (keepSameFromText(text)) ops.push({ op: "keep_same_places" });
  const noRetrace = noRetraceFromText(text);
  // "No street twice" alone is its own rule: it does not turn the walk into a loop.
  const loop = loopFromText(text, { walking: true });
  if (loop !== null) ops.push({ op: "set_loop", on: loop });
  if (noRetrace) ops.push({ op: "set_no_repeat", on: true });
  for (const category of excludedCategoriesFromText(text)) ops.push({ op: "exclude_category", category });
  return ops;
}

/**
 * The planning path reads whole sentences, not the short mid-walk messages the two readers above were written for, so a
 * duration is a time limit only when it is not about how near a place is, how long to stay at a stop, or a clock time.
 */
const NEAR_STAY_WORDS = [
  ...["ממני", "מפה", "מכאן", "מהבית", "מהמלון", "תעצור", "עצירה", "עצירות", "להישאר", "להשאר", "תישאר"].map(he),
  ...["of me", "from me", "from here", "away", "near me", "stop for", "stop at", "stay", "stopping", "for coffee", "pause"].map(en),
];
const CLOCK_TIME = /(?<![\p{L}\d])(?:עד|until|till|by)\s+(?:שעה\s+)?\d{1,2}(?::\d{2})?(?![\p{L}\d:])(?!\s*(?:דק|שע|min|hour|hr|h\b))/u;
const DURATION = "(?:\\d+(?:[.,]\\d+)?\\s*(?:שעות|שעה|דקות|דקה|hours?|hrs?|minutes?|mins?)|שעתיים(?: וחצי)?|שעה וחצי|חצי שעה|רבע שעה|שלושת רבעי שעה|(?:an? )?hour and a half|half an hour|an hour)";
const WALK_WORD = "(?:מסלול|הליכה|טיול|walk|route|trip)";
const NEXT_TO_WALK = [new RegExp(`${WALK_WORD}\\s+(?:של\\s+)?(${DURATION})(?![\\p{L}\\d])`, "u"), new RegExp(`(?<![\\p{L}\\d])(${DURATION})\\s+${WALK_WORD}(?![\\p{L}\\d])`, "u")];

export function planningBudgetFromText(text: string): number | null {
  const t = clean(text);
  if (CLOCK_TIME.test(t) || NEAR_STAY_WORDS.some((w) => new RegExp(w, "u").test(t))) return null;
  const said = budgetFromText(text);
  if (said !== null) return said;
  for (const re of NEXT_TO_WALK) {
    const m = re.exec(t);
    if (m) return budgetFromText(m[1]);
  }
  return null;
}

/** "Why no park?" asks about a rule, it does not state one. */
export function planningExclusionsFromText(text: string): AttractionCategory[] {
  const statements = text.split(/[.!?\n]+/).filter((c) => !/^\s*(?:ו?למה|מדוע|why)(?![\p{L}])/iu.test(c));
  return excludedCategoriesFromText(statements.join(". "));
}
