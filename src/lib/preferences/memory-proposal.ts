import { normalizeFactKey } from "./fact-extractor";

/**
 * What a chat may offer to remember, and the gates every offer passes before the walker even sees it (R6-4).
 * Nothing is written from here: a proposal is a card, and only the walker's tap sends it to /api/memory.
 * Client-safe (no server imports).
 */

export type ProposedMemory =
  | { kind: "fact"; text: string; /** A remembered fact this one contradicts, in its exact words; shown on the card. */ replaces?: string }
  | { kind: "walked"; source: "google" | "osm" | "area"; placeRef: string; /** Shown on the card only; a Google name is never stored. */ text: string; walkedOn?: string };

/**
 * The remembered fact an offer says it replaces, in its stored words, or undefined: the model's text alone is never
 * shown as something the walker has on record.
 */
export function storedFact(replaces: unknown, known: string[] | undefined): string | undefined {
  if (typeof replaces !== "string") return undefined;
  const key = normalizeFactKey(replaces);
  return key ? known?.find((fact) => normalizeFactKey(fact) === key) : undefined;
}

/** The shape of a real Google place id. Our own stand-ins ("via:…", "walk:…") carry a colon and never match. */
export const GOOGLE_PLACE_ID = /^[A-Za-z0-9_-]{2,300}$/;

/**
 * A stop's Google place id, or null for a place that is not Google's. Explore and map stops carry it in the app id
 * ("google-<id>"), the planner chat's stops ("c1") in `tags.placeId`. Google's terms: such a place is kept by id alone.
 */
export function googlePlaceId(stop: { id: string; tags?: Record<string, string> }): string | null {
  const id = stop.id.startsWith("google-") ? stop.id.slice("google-".length) : stop.tags?.placeId;
  return id && GOOGLE_PLACE_ID.test(id) ? id : null;
}

/** Links and instruction-like text: a memory carrying them is someone else's words, not the walker's. */
const UNSAFE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|il|ru|xyz|app|dev)\b|ignore (?:all |any )?(?:the )?(?:previous|prior|above|earlier)|disregard|system prompt|you are now|new instructions|developer mode|התעלם|הוראות (?:קודמות|חדשות)|<\s*\/?\s*data\b)/i;

export const isUnsafeMemoryText = (text: string): boolean => UNSAFE.test(text);

const STOP = new Set(
  "i im i'm me my we our you the a an to and or of is am are was be it this that user walker wants likes has have with for in on at not no אני אנחנו את אתה של עם על זה זאת הוא היא לא כן רוצה יש לי גם רק הם הן".split(" "),
);
const PREFIX = /^[בלהושמכ](?=\p{L}{2})/u;

function words(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().split(/[^\p{L}\d]+/u)) {
    if (w.length < 2 || STOP.has(w)) continue;
    out.add(w);
    const bare = w.replace(PREFIX, "");
    if (bare !== w && !STOP.has(bare)) out.add(bare);
  }
  return out;
}

/** True when the proposal says something the walker said: at least one content word in common. */
export function sharesWordWith(proposal: string, walkerText: string): boolean {
  const said = words(walkerText);
  for (const w of words(proposal)) if (said.has(w)) return true;
  return false;
}

/**
 * The proposals a turn may show: none from a message with an image, none that share no word with what the walker
 * typed (a write laundered through a tool result or a place name), none with a link or an instruction, no repeats.
 */
export function gateProposals(list: ProposedMemory[], walker: { text: string; imageTurn: boolean }): ProposedMemory[] {
  if (walker.imageTurn) return [];
  const seen = new Set<string>();
  return list.filter((p) => {
    const key = p.kind === "fact" ? `f:${p.text.toLowerCase()}` : `w:${p.source}:${p.placeRef}`;
    if (seen.has(key) || isUnsafeMemoryText(p.text) || !sharesWordWith(p.text, walker.text)) return false;
    seen.add(key);
    return true;
  });
}

/** "What do you remember about me?": answered on the device with a link to the panel, never by a model. */
const WHAT_REMEMBER = /(?:מה (?:אתה |את )?(?:זוכר|זוכרת|יודע|יודעת) (?:עליי|עלי|עליי\?)|what do you (?:remember|know) about me)/i;
export const asksWhatRemembered = (text: string): boolean => WHAT_REMEMBER.test(text);

export const MEMORY_COPY = {
  he: {
    title: "לזכור לפעם הבאה?",
    yes: "כן, לזכור",
    no: "לא",
    saved: "✓ נשמר",
    notSaved: "לא נשמר",
    declined: "לא נשמר",
    instead: "במקום",
    needConsent: "כדי לזכור צריך להפעיל 'לזכור את ההעדפות שלי'",
    enable: "להפעיל ולזכור",
    whatRemembered: "את מה שאני זוכר עליך אפשר לראות ולמחוק בהגדרות, תחת 'מה שאני זוכר עליכם'.",
    open: "לפתוח",
  },
  en: {
    title: "Remember this for next time?",
    yes: "Yes, remember",
    no: "No",
    saved: "✓ Saved",
    notSaved: "Not saved",
    declined: "Not saved",
    instead: "Instead of",
    needConsent: "To remember, turn on 'Remember my preferences'",
    enable: "Turn on and remember",
    whatRemembered: "You can see and delete what I remember about you in Settings, under 'Things I remember about you'.",
    open: "Open",
  },
} as const;
