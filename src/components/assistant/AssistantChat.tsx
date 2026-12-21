"use client";

import { createPortal } from "react-dom";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type CSSProperties, type ReactNode } from "react";

import { useBackToClose } from "@/lib/hooks/useBackToClose";
import { onAccessTurnedOff } from "@/lib/walk/active-access";

import { recognitionLang, textLang, useSpeechInput } from "@/lib/speech/recognition";
import { speak, stopSpeaking, ttsSupported } from "@/lib/walk/tts";

import { ThinkingDots } from "@/components/ui/ThinkingDots";
import { MoreGroup, MoreRow, MoreSeg, MoreSheet } from "@/components/ui/MoreSheet";
import { R58Icon } from "@/components/ui/r58-icons";
import { PLAN_COPY } from "@/components/route/plan-copy";
import { AdvancedSheet, ChatsSheet, ModelSheet } from "@/components/assistant/PlanSheets";
import { Button } from "@/components/ui";
import { ChatIcon, FoodIcon, MuseumIcon, PinIcon, PlusIcon, ChevronDownIcon, CloseIcon, ImageIcon, MicIcon, PlanIcon, TreeIcon, ViewpointIcon, SlidersIcon, SpeakerIcon, StopIcon, WarnIcon, CollapseIcon, ExpandIcon } from "@/components/ui/icons";
import {
  DEFAULT_PACE_MIN_PER_KM,
  type AssistantState,
  type BuildAction,
  type Candidate,
  type WalkParams,
  isDestinationStop,
  stopMinutes,
} from "@/lib/assistant/state";
import { dwellMinutes, legPace } from "@/lib/walk/timing";
import { createClient } from "@/lib/supabase/client";
import { useHydrated } from "@/lib/hooks/useHydrated";
import type { AssistantDefaults } from "@/lib/assistant/defaults";
import type { CurrentWalk } from "@/lib/assistant/current-walk";
import { AssistantSettings, MODEL_COPY, ModelChoice, modelChoiceLabel, PACE_PRESETS, paceLabel, useAssistantDefaults, type AssistantLang } from "./AssistantSettings";
import { StartLocationPicker } from "./StartLocationPicker";
import { readFreshPosition } from "@/lib/geo/fresh-fix";
import { haversineDistance } from "@/lib/utils/geo";
import { useFocusMemory } from "./useFocusMemory";
import { activeFocus, focusName, type FocusType, type WalkFocus } from "@/lib/assistant/focus";
import { OFFER_TAP_SAME_START_M } from "@/lib/assistant/offers";
import type { Attraction, AttractionCategory, Coordinates } from "@/lib/types";
import { ACCESS_PROFILES } from "@/lib/walk/access";
import { googleKindTags } from "@/lib/places/google-kind";
import { BTN_ALT_SM, chipCell } from "@/components/ui/panel-style";
import { isExploreRequest } from "@/lib/walk/chat/explore";
import { asksWhatRemembered, MEMORY_COPY, type ProposedMemory } from "@/lib/preferences/memory-proposal";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface ChatSummary {
  id: string;
  title: string;
}

interface AssistantReply {
  chatId: string;
  reply: string;
  state: AssistantState;
  action: BuildAction | null;
  askLimits?: boolean;
  choices?: string[] | null;
  /** What Sol offers to remember; nothing is saved until the walker taps yes (R6-4). */
  proposedMemory?: ProposedMemory[] | null;
  paceKnown?: boolean;
  error?: string;
}

export interface AssistantBuild {
  origin: Coordinates;
  availableMinutes: number;
  walkingPaceMinPerKm: number;
  radiusMeters: number;
  maxEndDistanceFromOriginMeters?: number;
  stops: Attraction[];
  /** The walker stated an order: visit the stops exactly as listed. */
  fixedOrder?: boolean;
  /** The walker stated a pace (not the default): a mid-walk rebuild uses it instead of the walk's own. */
  paceExplicit?: boolean;
  /** Route rules the walker stated; sent with every (re)build of this walk. */
  routeRules?: { noRepeat?: boolean; avoidStreets?: string[]; avoidDangerous?: boolean; stayInArea?: string; restMinutes?: number; access?: "stroller" | "wheelchair"; accessFrom?: "memory" | "words"; maxGradePct?: number };
  /** The route the assistant checked: the planner shows this one for this build. */
  geometry?: Coordinates[];
  /** The time limit was set in this turn: mid-walk, availableMinutes means minutes from now. */
  timeExplicit?: boolean;
  /** An end limit was stated in this turn (0 is "back where I started"): mid-walk it applies to the rebuild. */
  endExplicit?: boolean;
  /** Kinds of place the walker said no to in the chat: the walk keeps them as its own constraint. */
  excludedCategories?: AttractionCategory[];
  /** The loop is the app's own default for an open walk (not the walker's): the walk's plan state does not hold it as a rule. */
  appLoop?: boolean;
}

interface AssistantChatProps {
  /** Where the walker is now (GPS or map pin). */
  origin: Coordinates | null;
  /** The start is the walker's own GPS position ("My location"): each message re-reads it before sending. */
  originIsHere?: boolean;
  isBuilding: boolean;
  /** Places the chat has found, shown as pins on the map. */
  onPlacesChange: (places: Attraction[]) => void;
  /** Resolves false when the route could not be built, so the chat can say the map did not change. */
  onBuild: (build: AssistantBuild) => Promise<boolean> | void;
  /** The walk on the map right now, read at send time so "extend" knows what to extend. */
  getCurrentWalk?: () => CurrentWalk | null;
  /** Saved places the walker queued for this walk; the assistant must include them. */
  queuedPlaces?: { name: string; coordinates: Coordinates }[];
  /** A walk is in progress: the chat plans from where the walker is now, not the original start. */
  walking?: boolean;
  /** A place name in the chat was tapped: bring it into view on the map. */
  onFocusPlace: (coordinates: Coordinates) => void;
  /** The chat covers the screen. The planner owns this (it also lifts the sidebar and hides the tab bar). */
  fullScreen?: boolean;
  /** Absent: the chat offers no full-screen button. */
  onFullScreenChange?: (full: boolean) => void;
  /** Tells the planner whether the chat has no message yet (the Plan's host greeting shows then). */
  onEmptyChange?: (empty: boolean) => void;
  /** A walk has been built and can be started. */
  walkReady: boolean;
  onStart: (simulate: boolean) => void;
  /** The walker picked a start point (GPS or searched place). */
  onSetOrigin: (coordinates: Coordinates, source?: "here") => void;
  /** Only a rough (IP-city) position is known: show that area, without choosing a start. */
  onFocusArea?: (coordinates: Coordinates) => void;
  /** Text to put in the message box (e.g. "like my last walk, but here"); a new `tick` puts it there again. */
  prefill?: { text: string; tick: number } | null;
  /** A new value starts a new chat (the walker started over). */
  resetTick?: number;
  /** "Clear" was tapped: the planner drops its route and pins too. */
  onClear?: () => void;
  /** The walker turned learning on from a memory card: an explicit yes. */
  onEnableLearning?: () => void;
  /** The words of the chat's own chrome (the planner's language). The assistant answers in the language it is written to. */
  lang?: AssistantLang;
  /** A new `tick` opens the start-point chooser (the header's location chip). */
  startTick?: number;
  /** A new `tick` opens the Previous chats sheet (the desktop header's history button). */
  chatsTick?: number;
  /** A vibe picked on Home: the same as tapping that tile here. A new `tick` applies it again. */
  presetTheme?: { id: string; tick: number } | null;
  /** The planner's rows for the "More" sheet: the Route group, and the Settings rows. `morePrefs` is what the preferences row opens besides the assistant's own. */
  moreRoute?: (close: () => void) => ReactNode;
  moreSettings?: (close: () => void) => ReactNode;
  /** Settings rows that come after the dictation language (the simulated walk). */
  moreSettingsTail?: (close: () => void) => ReactNode;
  morePrefs?: ReactNode;
  /** Advanced planning sheet: the last row opens today's full sub-planner. */
  onFullPlanner?: () => void;
  /** Start sheet: "Choose on map" (the planner opens the map so a tap sets the start). */
  onChooseOnMap?: () => void;
}

const CHAT_KEY = "traike-assistant-chat";
const NEAR_BOTTOM_PX = 48;
const FULL_LABEL = { he: { enter: "צ׳אט במסך מלא", short: "מסך מלא", exit: "יציאה ממסך מלא" }, en: { enter: "Full-screen chat", short: "Full screen", exit: "Leave full screen" } } as const;

/** The chat's own labels. What is sent to the assistant (theme messages, the limits summary) stays in the walker's language or English. */
const COPY = {
  en: {
    title: "Plan with Traike",
    more: "More",
    moreClose: "Close",
    groupChat: "Chat",
    groupRoute: "Route",
    groupSettings: "Settings",
    dictLang: "Dictation language",
    prefsAndWalk: "Preferences and walk settings",
    chats: (n: number) => `Chats (${n})`,
    pastChats: "Past chats",
    newChat: "New chat",
    newMessages: "New messages",
    clear: "Clear",
    settingsTitle: "Preferences",
    settingsAria: "Assistant preferences",
    noChats: "No chats yet.",
    deleteChat: "Delete chat",
    clickToCopy: "Click to copy",
    copied: "Copied",
    readAloud: "Read aloud",
    stopReading: "Stop reading",
    startWalk: "Start walk",
    simulate: "Simulate (10×)",
    thinking: "Thinking…",
    placeholder: "Habima, a market, Jaffa…",
    addImage: "Add image",
    removeImage: "Remove image",
    customWalk: "Custom Walk",
    dictate: "Dictate",
    stopDictation: "Stop dictation",
    dictHe: "Dictation language: Hebrew. Tap for English",
    dictEn: "Dictation language: English. Tap for Hebrew",
    building: "Building your walk…",
    loading: "Loading…",
    send: "Send",
    stop: "Stop",
    unreachable: "Could not reach the assistant. Check your connection.",
    wrong: "Something went wrong. Try again.",
    aiDown: "The assistant isn't available right now, try again.",
    busyNow: "Still working on your last message.",
    resting: "The assistant is resting for today. Try again tomorrow.",
    limits: {
      timeMinutes: "Time available",
      radiusKm: "Search radius from you",
      endDistanceKm: "End at most this far from the start",
      maxWalkKm: "Max walking distance",
      min: "min",
      km: "km",
      backToStart: "Back to start",
      noLimit: "No limit",
      other: "other",
      pace: "How fast do you usually walk? (once)",
      confirm: "Confirm",
    },
  },
  he: {
    title: "תכנון עם טרייק",
    more: "עוד",
    moreClose: "סגירה",
    groupChat: "שיחה",
    groupRoute: "מסלול",
    groupSettings: "הגדרות",
    dictLang: "שפת הכתבה",
    prefsAndWalk: "העדפות והגדרות הליכה",
    chats: (n: number) => `שיחות (${n})`,
    pastChats: "שיחות קודמות",
    newChat: "שיחה חדשה",
    newMessages: "הודעות חדשות",
    clear: "ניקוי",
    settingsTitle: "העדפות",
    settingsAria: "העדפות העוזר",
    noChats: "אין שיחות עדיין.",
    deleteChat: "מחיקת שיחה",
    clickToCopy: "לחצו להעתקה",
    copied: "הועתק",
    readAloud: "הקראה",
    stopReading: "עצירת הקראה",
    startWalk: "התחלת הליכה",
    simulate: "הדמיה (פי 10)",
    thinking: "חושב…",
    placeholder: "מה בא לכם? שוק, פארק, קפה…",
    addImage: "הוספת תמונה",
    removeImage: "הסרת תמונה",
    customWalk: "הליכה משלי",
    dictate: "הכתבה",
    stopDictation: "עצירת הכתבה",
    dictHe: "שפת ההכתבה: עברית. הקישו לאנגלית",
    dictEn: "שפת ההכתבה: אנגלית. הקישו לעברית",
    building: "בונה את המסלול…",
    loading: "טוען…",
    send: "שליחה",
    stop: "עצירה",
    unreachable: "לא הצלחתי להגיע לעוזר. בדקו את החיבור.",
    wrong: "משהו השתבש. נסו שוב.",
    aiDown: "העוזר לא זמין כרגע, נסו שוב",
    busyNow: "עדיין עובד על ההודעה הקודמת שלכם.",
    resting: "העוזר נח להיום. נסו שוב מחר.",
    limits: {
      timeMinutes: "זמן פנוי",
      radiusKm: "רדיוס חיפוש ממך",
      endDistanceKm: "לסיים עד מרחק זה מההתחלה",
      maxWalkKm: "מרחק הליכה מרבי",
      min: "דק׳",
      km: "ק״מ",
      backToStart: "חזרה להתחלה",
      noLimit: "ללא הגבלה",
      other: "אחר",
      pace: "באיזה קצב אתם הולכים בדרך כלל? (פעם אחת)",
      confirm: "אישור",
    },
  },
} as const;

const MAX_IMAGES = 5;

/** Shrinks an attached image to at most 1280px on its long side, as a JPEG data URL. */
async function toSmallDataUrl(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch {
    return null;
  }
}

// Unstated limits mean "no limit": the planner's largest accepted values.
const NO_LIMIT_MINUTES = 480;
const NO_LIMIT_RADIUS_KM = 10;
const DEFAULT_PACE = DEFAULT_PACE_MIN_PER_KM;

/** Message text with markdown asterisks removed and known place names turned into tappable links. */
function renderMessage(
  content: string,
  places: Candidate[],
  onFocusPlace: (coordinates: Coordinates) => void,
) {
  // A "⚠" in a reply (the assistant's own warnings) is drawn with the set's warning icon, not the font's glyph.
  return content
    .replace(/\*\*/g, "")
    .split(/⚠\s*/)
    .map((segment, i) => (
      <Fragment key={i}>
        {i > 0 ? <WarnIcon className="me-1.5 inline h-[17px] w-[17px] align-[-3px] text-terra" /> : null}
        {renderPlaces(segment, places, onFocusPlace)}
      </Fragment>
    ));
}

function renderPlaces(text: string, places: Candidate[], onFocusPlace: (coordinates: Coordinates) => void) {
  // The model often shortens a name ("אתגר בטבע" for "אתגר בטבע - סולמות וחבלים"), so each
  // place answers to its full name and to the part before a dash, comma or bracket.
  const byName = new Map<string, Candidate>();
  for (const c of places) {
    const short = c.name.split(/\s[-–—]\s|,|\(/)[0].trim();
    for (const n of [c.name, short]) if (n.length >= 3 && !byName.has(n)) byName.set(n, c);
  }
  const names = [...byName.keys()].sort((x, y) => y.length - x.length);
  if (names.length === 0) return text;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${escaped.join("|")})`));
  return parts.map((part, i) => {
    const place = byName.get(part);
    if (!place) return part;
    return (
      <button
        key={i}
        type="button"
        className="font-semibold text-terra underline decoration-dotted underline-offset-2"
        onClick={() => onFocusPlace(place.coordinates)}
      >
        {part}
      </button>
    );
  });
}

/** Candidates the reply talks about (by full or shortened name); all of them when it names none. */
function mentionedPlaces(reply: string, places: Candidate[]): Candidate[] {
  const hits = places.filter((c) => {
    const short = c.name.split(/\s[-–—]\s|,|\(/)[0].trim();
    return reply.includes(c.name) || (short.length >= 3 && reply.includes(short));
  });
  return hits.length > 0 ? hits : places;
}

type LimitKey = "timeMinutes" | "radiusKm" | "endDistanceKm" | "maxWalkKm";
type Limits = Record<LimitKey, number | null> & { paceMinPerKm?: number };

const LIMIT_ROWS: Array<{ key: LimitKey; label: string; unit: string; options: number[] }> = [
  { key: "timeMinutes", label: "Time available", unit: "min", options: [30, 60, 90, 120, 180] },
  { key: "radiusKm", label: "Search radius from you", unit: "km", options: [1, 2, 5, 10] },
  { key: "endDistanceKm", label: "End at most this far from the start", unit: "km", options: [0, 1, 2, 5] },
  { key: "maxWalkKm", label: "Max walking distance", unit: "km", options: [3, 5, 8, 12] },
];

const NO_LIMITS: Limits = { timeMinutes: null, radiusKm: null, endDistanceKm: null, maxWalkKm: null };

function describeLimits(l: Limits): string {
  return (
    "Limits: " +
    LIMIT_ROWS.map((r) => `${r.label.toLowerCase()}: ${l[r.key] === null ? "no limit" : `${l[r.key]} ${r.unit}`}`).join("; ") +
    (l.paceMinPerKm ? `; walking pace: ${l.paceMinPerKm} min/km` : "")
  );
}

function LimitsBox({
  onConfirm,
  disabled,
  lang,
  defaults,
  askPace,
  initial,
}: {
  onConfirm: (l: Limits) => void;
  disabled: boolean;
  lang: AssistantLang;
  defaults: AssistantDefaults;
  askPace: boolean;
  /** Limits the walker already stated in chat; they win over the saved defaults. */
  initial?: Partial<Limits>;
}) {
  const L = COPY[lang].limits;
  // Starts from the walker's saved defaults (the gear menu); anything unset is "no limit".
  const [limits, setLimits] = useState<Limits>({
    timeMinutes: initial?.timeMinutes ?? defaults.timeMinutes ?? null,
    radiusKm: initial?.radiusKm ?? defaults.radiusKm ?? null,
    endDistanceKm: initial?.endDistanceKm ?? defaults.endDistanceKm ?? null,
    maxWalkKm: initial?.maxWalkKm ?? defaults.maxWalkKm ?? null,
  });
  return (
    <div className="space-y-2 rounded-xl border border-charcoal/10 bg-paper p-3">
      {LIMIT_ROWS.map((row) => (
        <div key={row.key} className="space-y-1">
          <p className="text-xs font-medium text-charcoal/70">{L[row.key]}</p>
          <div className="flex flex-wrap items-center gap-1">
            {row.options.map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setLimits((l) => ({ ...l, [row.key]: o }))}
                className={chipCell(limits[row.key] === o)}
              >
                {o === 0 ? L.backToStart : `${o} ${row.unit === "min" ? L.min : L.km}`}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setLimits((l) => ({ ...l, [row.key]: null }))}
              className={chipCell(limits[row.key] === null)}
            >
              {L.noLimit}
            </button>
            <input
              type="number"
              min={1}
              inputMode="decimal"
              placeholder={L.other}
              aria-label={`${L[row.key]} (${row.unit === "min" ? L.min : L.km})`}
              className="w-16 rounded-full border border-charcoal/15 px-2 py-1 text-xs"
              value={limits[row.key] !== null && !row.options.includes(limits[row.key] as number) ? (limits[row.key] as number) : ""}
              onChange={(e) => {
                const n = Number(e.target.value);
                setLimits((l) => ({ ...l, [row.key]: n > 0 ? n : null }));
              }}
            />
          </div>
        </div>
      ))}
      {askPace && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-charcoal/70">{L.pace}</p>
          <div className="flex flex-wrap gap-1">
            {PACE_PRESETS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setLimits((l) => ({ ...l, paceMinPerKm: p.value }))}
                className={chipCell(limits.paceMinPerKm === p.value)}
              >
                {paceLabel(p, lang, false)}
              </button>
            ))}
          </div>
        </div>
      )}
      <Button fullWidth disabled={disabled} onClick={() => onConfirm(limits)}>
        {L.confirm}
      </Button>
    </div>
  );
}

const BUSY_RETRIES = 15;
const BUSY_RETRY_MS = 2000;

/** The food kinds the chat holds, by name: all of food, markets only, or food only. */
const primaryLabel = (theme: NonNullable<WalkParams["theme"]>, lang: "en" | "he"): string => {
  const market = theme.kinds.includes("market");
  const food = theme.kinds.some((k) => k !== "market");
  if (market && food) return lang === "he" ? "אוכל ושווקים" : "Food & Markets";
  return market ? (lang === "he" ? "שווקים" : "Markets") : lang === "he" ? "אוכל" : "Food";
};
const REMOVE_PRIMARY = { he: "להסיר את סוג האטרקציה", en: "Remove the main attraction type" } as const;
const FOCUS_PREFIX = { he: { lead: "מועדף", only: "רק" }, en: { lead: "Preferred", only: "Only" } } as const;

/** The pill's names for the attraction types that lead the walk. */
const focusPillNames = (focus: Pick<WalkFocus, "types">, theme: WalkParams["theme"], lang: "en" | "he"): string =>
  focus.types.map((t) => (t === "food_markets" && theme ? primaryLabel(theme, lang) : focusName(t, lang === "he"))).join(", ");
const PILL = "flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-tk-line bg-tk-bubble px-3 text-[14px] font-semibold text-tk-ink";
/** Stroller and wheelchair routing changes what gets built, so it is always on screen while it is on. */
const ACCESS_LABEL = { he: { stroller: "מסלול לעגלה", wheelchair: "מסלול לכיסא גלגלים" }, en: { stroller: "Stroller route", wheelchair: "Wheelchair route" } } as const;
const REMOVE_ACCESS = { he: "לכבות מצב נגישות", en: "Turn off the access mode" } as const;
/** The slim header of the full-screen chat. */
const FULL_HEAD = { he: { back: "חזרה", start: "המיקום שלי", chosen: "נקודת התחלה", menu: "עוד אפשרויות" }, en: { back: "Back", start: "My location", chosen: "Start point", menu: "More" } } as const;

/** The theme chips. `type` is what the server is told, as data; `id` is the English label (what a picked chip is remembered by); `message` is what the assistant is sent. */
const THEME_ICON: Partial<Record<FocusType, (props: { className?: string }) => ReactNode>> = {
  must_see: MuseumIcon,
  food_markets: FoodIcon,
  viewpoints: ViewpointIcon,
  nature_parks: TreeIcon,
  hidden_gems: PinIcon,
};

export const THEMES = [
  { id: "Must-see Places", type: "must_see" as FocusType, label: { en: "Landmarks", he: "אתרי חובה" }, message: { en: "Show me the must-see places", he: "הראו לי את אתרי החובה" }, image: "/images/traike/vibes-r23/must-see.jpg" },
  { id: "Food & Markets", type: "food_markets" as FocusType, label: { en: "Food markets", he: "אוכל ושווקים" }, message: { en: "I want good food and markets", he: "אני רוצה אוכל טוב ושווקים" }, image: "/images/traike/vibes-r23/food.jpg" },
  { id: "Viewpoints & Scenery", type: "viewpoints" as FocusType, label: { en: "Viewpoints", he: "תצפיות ונוף" }, message: { en: "I want viewpoints and scenery", he: "אני רוצה תצפיות ונוף" }, image: "/images/traike/vibes-r23/viewpoints.jpg" },
  { id: "Nature & Parks", type: "nature_parks" as FocusType, label: { en: "Parks", he: "טבע ופארקים" }, message: { en: "I want nature and parks", he: "אני רוצה טבע ופארקים" }, image: "/images/traike/vibes-r23/nature.jpg" },
  { id: "Hidden Gems", type: "hidden_gems" as FocusType, label: { en: "Hidden gems", he: "פינות נסתרות" }, message: { en: "Show me hidden gems", he: "הראו לי פינות נסתרות" }, image: "/images/traike/vibes-r23/hidden.jpg" },
];

function toAttraction(c: Candidate, params?: WalkParams): Attraction {
  const plan = params?.stops?.[c.id];
  const destination = params ? isDestinationStop(c, params) : false;
  return {
    id: c.id,
    name: c.name,
    coordinates: c.coordinates,
    category: c.category === "area" ? "landmark" : c.category,
    // The walk's destination (a hotel, an address) is arrived at, not visited.
    avgVisitMinutes: destination ? 0 : dwellMinutes(params?.stops, c.id, stopMinutes(c, params ?? {})),
    ...(plan?.pace !== undefined ? { legPaceMinPerKm: legPace(params?.stops, c.id, (params?.paceMinPerKm ?? DEFAULT_PACE) * (params?.access ? ACCESS_PROFILES[params.access].paceFactor : 1)) } : {}),
    tags: { source: "assistant", placeId: c.placeId, ...googleKindTags(c.googleType), ...(c.lodging ? { lodging: "1" } : {}), ...(c.asked ? { asked: "1" } : {}), ...(destination ? { destination: "1" } : {}) },
  };
}

export function AssistantChat({ origin, originIsHere = false, isBuilding, onPlacesChange, onBuild, getCurrentWalk, queuedPlaces, walking, onFocusPlace, walkReady, onStart, onSetOrigin, onFocusArea, prefill, resetTick, onClear, onEnableLearning, lang = "en", fullScreen = false, onFullScreenChange, onEmptyChange, startTick = 0, chatsTick = 0, presetTheme = null, moreRoute, moreSettings, moreSettingsTail, morePrefs, onFullPlanner, onChooseOnMap }: AssistantChatProps) {
  const t = COPY[lang];
  const getCurrentWalkRef = useRef(getCurrentWalk);
  getCurrentWalkRef.current = getCurrentWalk;
  const queuedRef = useRef(queuedPlaces ?? []);
  queuedRef.current = queuedPlaces ?? [];
  const walkingRef = useRef(walking ?? false);
  walkingRef.current = walking ?? false;
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [showChats, setShowChats] = useState(false);
  const [places, setPlaces] = useState<Candidate[]>([]);
  const [statedLimits, setStatedLimits] = useState<Partial<Limits>>({});
  // The server HTML is typable but dead until hydration: keep it disabled so nothing typed there is lost.
  const hydrated = useHydrated();
  const [text, setText] = useState("");
  useEffect(() => {
    if (prefill) setText(prefill.text);
  }, [prefill]);
  const dictationBase = useRef("");
  // The browser recognises one language per tap and cannot tell Hebrew from English by ear: the walker picks it (עב / EN).
  const [micLang, setMicLang] = useState<"he" | "en" | null>(null);
  const mic = useSpeechInput(
    (spoken) => setText(dictationBase.current ? `${dictationBase.current} ${spoken}` : spoken),
    () => micLang ?? recognitionLang(text, typeof navigator === "undefined" ? "" : navigator.language),
  );
  const shownMicLang = micLang ?? recognitionLang(text, typeof navigator === "undefined" ? "" : navigator.language);
  const [canSpeak, setCanSpeak] = useState(false);
  useEffect(() => setCanSpeak(ttsSupported()), []);
  // Which reply is being read aloud, so its button can stop it. The browser has no "finished" callback through speak(), so poll.
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  useEffect(() => {
    if (speakingIdx === null) return;
    const id = window.setInterval(() => {
      if (!window.speechSynthesis.speaking) setSpeakingIdx(null);
    }, 400);
    return () => window.clearInterval(id);
  }, [speakingIdx]);
  useEffect(() => () => stopSpeaking(), []);
  const [themes, setThemes] = useState<string[]>([]);
  // The attraction types the chat holds (from the server); removing them is told to the server with the next message.
  const [walkParams, setWalkParams] = useState<Pick<WalkParams, "focus" | "theme">>({});
  const removedPrimaryRef = useRef(false);
  // The pill was removed in this chat: the remembered types are not shown again until a new chat.
  const [focusRemoved, setFocusRemoved] = useState(false);
  const focusMemory = useFocusMemory();
  const [walkAccess, setWalkAccess] = useState<WalkParams["access"]>(undefined);
  const removedAccessRef = useRef(false);
  // Switched off on the walk screen: the pill goes, and the next message tells the server.
  useEffect(
    () =>
      onAccessTurnedOff(() => {
        setWalkAccess(undefined);
        removedAccessRef.current = true;
      }),
    [],
  );
  // Full screen keeps the start picker and the chat list/new/preferences row behind two header buttons.
  const [startOpen, setStartOpen] = useState(false);
  const [chatsSheet, setChatsSheet] = useState(false);
  const [modelSheet, setModelSheet] = useState(false);
  const [advancedSheet, setAdvancedSheet] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [askPace, setAskPace] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const [memoryCards, setMemoryCards] = useState<Array<{ memory: ProposedMemory; status: "open" | "saving" | "saved" | "failed" | "declined" | "consent" }>>([]);
  const mc = MEMORY_COPY[lang === "he" ? "he" : "en"];
  const saveMemory = async (index: number, enable = false) => {
    const card = memoryCards[index];
    if (!card) return;
    const set = (status: (typeof memoryCards)[number]["status"]) => setMemoryCards((cur) => cur.map((c, i) => (i === index ? { ...c, status } : c)));
    set("saving");
    try {
      if (enable) {
        const ok = await fetch("/api/consent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ consent: "granted" }) });
        if (!ok.ok) return set("failed");
        onEnableLearning?.();
      }
      const m = card.memory;
      const body = m.kind === "fact" ? { kind: "fact", text: m.text, ...(m.replaces ? { replaces: m.replaces } : {}) } : { kind: "walked", source: m.source, placeRef: m.placeRef, ...(m.source === "google" ? {} : { label: m.text }), ...(m.walkedOn ? { walkedOn: m.walkedOn } : {}), origin: "chat" };
      const res = await fetch("/api/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (res.status === 403) return set("consent");
      set(res.ok ? "saved" : "failed");
    } catch {
      set("failed");
    }
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const { defaults, setDefaults } = useAssistantDefaults();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  const refreshChats = useCallback(async () => {
    const { data } = await createClient()
      .from("assistant_chats")
      .select("id, title")
      .order("updated_at", { ascending: false })
      .limit(30);
    setChats((data ?? []) as ChatSummary[]);
  }, []);

  useEffect(() => {
    void refreshChats();
  }, [refreshChats]);

  // Follow the conversation only when the walker sent the message or was already at the bottom; otherwise offer a pill.
  const atBottomRef = useRef(true);
  const [showNewest, setShowNewest] = useState(false);
  const lastRole = messages[messages.length - 1]?.role;
  const seenRef = useRef<{ count: number; role?: string }>({ count: 0 });
  // The message count whose long reply was opened at its first line: later renders must not pull it to the end.
  const openedAtStartRef = useRef(0);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const seen = seenRef.current;
    seenRef.current = { count: messages.length, role: lastRole };
    if (messages.length === 0) {
      list.scrollTop = 0;
      openedAtStartRef.current = 0;
      atBottomRef.current = true;
      setShowNewest(false);
      return;
    }
    if (openedAtStartRef.current === messages.length) return;
    openedAtStartRef.current = 0;
    if (lastRole === "user" || atBottomRef.current) {
      const isReply = lastRole === "assistant" && seen.role === "user" && messages.length === seen.count + 1;
      const reply = isReply ? list.querySelector<HTMLElement>("[data-last-message]") : null;
      if (reply && reply.offsetHeight > list.clientHeight) {
        list.scrollTop += reply.getBoundingClientRect().top - list.getBoundingClientRect().top;
        openedAtStartRef.current = messages.length;
        atBottomRef.current = false;
        setShowNewest(true);
        return;
      }
      list.scrollTop = list.scrollHeight;
      atBottomRef.current = true;
      setShowNewest(false);
    } else if (lastRole === "assistant") setShowNewest(true);
  }, [messages.length, lastRole, pending, walkReady, isBuilding]);

  // Plan on a phone (round 36): the sheet under the map strip scrolls, not the list. When a plan lands, scroll so the whole plan card
  // (the start button included) is above the dock; when a message is added to a ready plan, bring it into view between the map and the dock.
  const planSeenRef = useRef({ count: 0, ready: false });
  useLayoutEffect(() => {
    const seen = planSeenRef.current;
    planSeenRef.current = { count: messages.length, ready: walkReady };
    const page = listRef.current?.closest<HTMLElement>(".tk-plan-scroll.is-phone-plan");
    const dock = formRef.current;
    if (!page || !dock || !walkReady) return;
    const room = () => {
      const map = page.querySelector<HTMLElement>(".tk-plan-map");
      return { top: Math.max(page.getBoundingClientRect().top, map?.getBoundingClientRect().bottom ?? 0) + 12, bottom: dock.getBoundingClientRect().top - 12 };
    };
    const scrollTo = (el: HTMLElement | null | undefined) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const { top, bottom } = room();
      const down = r.bottom - bottom;
      const up = r.top - top;
      // Taller than the room: its first line wins.
      const move = down > 0 ? Math.min(down, up) : up < 0 ? up : 0;
      if (move !== 0) page.scrollTop += move;
      return true;
    };
    if (!seen.ready) {
      // Round 58: the ticket is the head, the stops and the actions; its bottom (Save, Start walk) sits just above the composer.
      const toBottom = () => {
        const actions = page.querySelector<HTMLElement>(".r58-tkact");
        if (!actions) return false;
        // The buttons stick over the composer on a phone; measure where they really belong.
        actions.style.position = "static";
        let down = actions.getBoundingClientRect().bottom - room().bottom;
        actions.style.position = "";
        // Never past the ticket's head: on a short phone (390x664) its title wins over the buttons.
        const head = page.querySelector<HTMLElement>(".r58-tkhead");
        if (head) down = Math.min(down, head.getBoundingClientRect().top - room().top);
        if (down > 0) page.scrollTop += down;
        return true;
      };
      const find = () => page.querySelector<HTMLElement>('[data-testid="plan-header-totals"]');
      if (!toBottom()) {
        if (!scrollTo(find())) window.requestAnimationFrame(() => scrollTo(find()));
      } else window.requestAnimationFrame(() => toBottom());
      return;
    }
    if (seen.count === 0 || messages.length <= seen.count) return;
    scrollTo(listRef.current?.querySelector<HTMLElement>("[data-last-message]"));
  }, [messages.length, walkReady]);

  const boxRef = useRef<HTMLDivElement>(null);

  // Round 14: on the Plan screen the chat is only the latest answer, the vibe tiles and the dock; the rest is under "More".
  const planMode = !fullScreen && !walking;
  const [moreOpen, setMoreOpen] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const chatsTickRef = useRef(chatsTick);
  useEffect(() => {
    if (chatsTick === chatsTickRef.current) return;
    chatsTickRef.current = chatsTick;
    setChatsSheet(true);
  }, [chatsTick]);
  const startPanelRef = useRef<HTMLDivElement>(null);
  const startTickRef = useRef(startTick);
  useEffect(() => {
    if (startTick === startTickRef.current) return;
    startTickRef.current = startTick;
    setStartOpen(true);
    window.setTimeout(() => startPanelRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
  }, [startTick]);
  const presetTickRef = useRef(presetTheme?.tick ?? 0);
  useEffect(() => {
    if (!presetTheme || presetTheme.tick === presetTickRef.current) return;
    presetTickRef.current = presetTheme.tick;
    // The tiles only show in an empty chat, so a vibe from Home starts a new one (the old one stays under past chats).
    if (messages.length > 0) newChat();
    setThemes([presetTheme.id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetTheme]);
  const answerIdx = messages[messages.length - 1]?.role === "assistant" ? messages.length - 1 : -1;
  const chatEmpty = messages.length === 0;
  useEffect(() => {
    onEmptyChange?.(chatEmpty);
  }, [chatEmpty, onEmptyChange]);
  const closeMore = () => setMoreOpen(false);

  // Full screen is a CSS switch in place: nothing remounts, so the draft, a pending reply and dictation carry on.
  const fullButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarScrollRef = useRef(0);
  const wasFullRef = useRef(false);
  const setFull = (full: boolean) => {
    if (full) sidebarScrollRef.current = boxRef.current?.closest("aside")?.scrollTop ?? 0;
    onFullScreenChange?.(full);
  };
  useBackToClose(fullScreen, () => onFullScreenChange?.(false), "traikeChatFull");
  useLayoutEffect(() => {
    if (fullScreen) {
      wasFullRef.current = true;
      return;
    }
    if (!wasFullRef.current) return;
    wasFullRef.current = false;
    const side = boxRef.current?.closest("aside");
    if (side) side.scrollTop = sidebarScrollRef.current;
    const list = listRef.current;
    if (list && atBottomRef.current) list.scrollTop = list.scrollHeight;
    fullButtonRef.current?.focus({ preventScroll: true });
  }, [fullScreen]);
  // The keyboard covers part of the screen without resizing it in some browsers: follow what is really visible.
  const [visible, setVisible] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    if (!fullScreen) return;
    const vv = window.visualViewport;
    const read = () => setVisible(vv ? { top: vv.offsetTop, height: vv.height } : null);
    read();
    vv?.addEventListener("resize", read);
    vv?.addEventListener("scroll", read);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onFullScreenChange?.(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      vv?.removeEventListener("resize", read);
      vv?.removeEventListener("scroll", read);
      window.removeEventListener("keydown", onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullScreen]);

  // The open chat survives a reload or a discarded tab: its id is kept on this device until New chat / Clear.
  const rememberChat = (id: string | null) => {
    try {
      if (id) localStorage.setItem(CHAT_KEY, id);
      else localStorage.removeItem(CHAT_KEY);
    } catch {
      // storage blocked: the chat is still under "Chats"
    }
  };

  const openChat = async (id: string, restoring = false) => {
    const supabase = createClient();
    const [{ data: rows }, { data: chat }] = await Promise.all([
      supabase
        .from("assistant_messages")
        .select("role, content")
        .eq("chat_id", id)
        .order("created_at", { ascending: true })
        .limit(400),
      supabase.from("assistant_chats").select("state").eq("id", id).maybeSingle(),
    ]);
    if (restoring && !chat) {
      rememberChat(null); // deleted, or pruned as the oldest of five
      return;
    }
    setChatId(id);
    rememberChat(id);
    atBottomRef.current = true;
    setMessages((rows ?? []) as Message[]);
    const candidates = ((chat?.state as Partial<AssistantState> | null)?.candidates ?? []) as Candidate[];
    setPlaces(candidates);
    const stored = (chat?.state as Partial<AssistantState> | null)?.params;
    setWalkParams({ focus: stored?.focus, theme: stored?.theme });
    setFocusRemoved(Boolean(stored?.focus?.off));
    removedPrimaryRef.current = false;
    setWalkAccess((chat?.state as Partial<AssistantState> | null)?.params?.access);
    removedAccessRef.current = false;
    const lastReply = [...((rows ?? []) as Message[])].reverse().find((m) => m.role === "assistant")?.content ?? "";
    onPlacesChange(mentionedPlaces(lastReply, candidates).map((c) => toAttraction(c)));
    setShowChats(false);
    setError(null);
  };

  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    let id: string | null = null;
    try {
      id = localStorage.getItem(CHAT_KEY);
    } catch {
      id = null;
    }
    // Offline or refused: the chat stays under "Chats"; nothing is shown that did not load.
    if (id) void openChat(id, true).catch(() => undefined);
    // openChat is rebuilt every render; this runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const newChat = () => {
    rememberChat(null);
    setMemoryCards([]);
    setChatId(null);
    setMessages([]);
    setPlaces([]);
    setWalkParams({});
    setFocusRemoved(false);
    void focusMemory.reload();
    removedPrimaryRef.current = false;
    setWalkAccess(undefined);
    removedAccessRef.current = false;
    onPlacesChange([]);
    setShowChats(false);
    setError(null);
  };

  const resetTickRef = useRef(resetTick);
  useEffect(() => {
    if (resetTick === resetTickRef.current) return;
    resetTickRef.current = resetTick;
    newChat();
    // newChat is rebuilt every render; this fires once per new tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetTick]);

  const deleteChat = async (id: string) => {
    await createClient().from("assistant_chats").delete().eq("id", id);
    if (id === chatId) newChat();
    void refreshChats();
  };

  const addImages = async (files: File[]) => {
    const urls = (await Promise.all(files.map(toSmallDataUrl))).filter((u): u is string => !!u);
    if (urls.length) setImages((cur) => [...cur, ...urls].slice(0, MAX_IMAGES));
  };

  // The send in flight, with what to put back if the walker undoes it.
  const inflight = useRef<{ ctl: AbortController; restore: { text: string; themes: string[]; images: string[]; choices: string[]; limitsOpen: boolean; count: number; typedOverride: boolean } } | null>(null);

  const undoSend = (failure?: string) => {
    const cur = inflight.current;
    if (!cur) return;
    inflight.current = null;
    cur.ctl.abort();
    // The browser dropping the request does not always stop the server's turn: tell it to stop (and stop spending).
    void fetch("/api/assistant/cancel", { method: "POST", keepalive: true }).catch(() => undefined);
    const r = cur.restore;
    setMessages((m) => m.slice(0, r.count));
    if (!r.typedOverride) {
      setText((t) => (t.trim() ? t : r.text));
      setThemes(r.themes);
      setImages(r.images);
    }
    setChoices(r.choices);
    setLimitsOpen(r.limitsOpen);
    setPending(false);
    setError(failure ?? null);
  };

  const send = async (event: FormEvent | null, override?: { message: string; limits?: Limits; primary?: FocusType[]; clearText?: boolean }) => {
    event?.preventDefault();
    const typed = override?.message ?? [...THEMES.filter((th) => themes.includes(th.id)).map((th) => th.message[lang]), text.trim()].filter(Boolean).join(". ");
    const sentImages = override ? [] : images;
    const message = typed || (sentImages.length ? "🖼" : "");
    if (!message || pending || isBuilding) return;
    // "What do you remember about me?" is answered here, from the app, never by a model.
    if (!sentImages.length && asksWhatRemembered(typed)) {
      if (!override) setText("");
      setMessages((m) => [...m, { role: "user", content: typed }, { role: "assistant", content: mc.whatRemembered }]);
      return;
    }
    const ctl = new AbortController();
    inflight.current = { ctl, restore: { text, themes, images, choices, limitsOpen, count: messages.length, typedOverride: !!override } };
    setLimitsOpen(false);
    setChoices([]);
    setMemoryCards([]);
    if (!override) {
      setText("");
      setThemes([]);
      setImages([]);
    } else if (override.clearText) {
      setText("");
    }
    setError(null);
    setMessages((m) => [...m, { role: "user", content: sentImages.length ? `${message} 🖼×${sentImages.length}` : message }]);
    setPending(true);
    try {
      const currentWalk = getCurrentWalkRef.current?.() ?? null;
      // In the order the walker tapped them: with few stops, the first picks get theirs first.
      const tapped = override ? (override.primary ?? []) : themes.flatMap((id) => THEMES.filter((th) => th.id === id).map((th) => th.type));
      const primary = tapped.length ? tapped : removedPrimaryRef.current ? [] : undefined;
      // "My location" is a start that moves with the walker: read it again now, so "from where I am" is where they are.
      let sendOrigin = origin;
      const here = originIsHere && !walkingRef.current;
      if (here && origin) {
        const fresh = await readFreshPosition();
        // A tap on a chip keeps the start the chip was checked from, unless the walker really moved.
        if (fresh && haversineDistance(fresh, origin) > (override && !override.limits ? OFFER_TAP_SAME_START_M : 30)) {
          sendOrigin = fresh;
          onSetOrigin(fresh, "here");
        }
      }
      const body = JSON.stringify({ chatId, message: typed, ...(primary ? { primary } : {}), ...(removedAccessRef.current ? { clearAccess: true } : {}), ...(currentWalk ? { current: currentWalk } : {}), origin: sendOrigin, ...(here && sendOrigin ? { originHere: true } : {}), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, defaults, ...(defaults.model ? { model: defaults.model } : {}), ...(defaults.depth ? { depth: defaults.depth } : {}), ...(queuedRef.current.length ? { queued: queuedRef.current } : {}), ...(walkingRef.current ? { walking: true } : {}), ...(sentImages.length ? { images: sentImages } : {}), ...(override ? { chip: true } : {}), ...(override?.limits ? { limits: override.limits } : {}), ...(isExploreRequest(typed) ? { explore: true } : {}) });
      // 409 "busy": an earlier turn of this user is still finishing on the server (e.g. one that was stopped).
      // Wait for it instead of leaving an unanswered bubble; Stop still cancels the wait.
      let response: Response;
      let data: AssistantReply;
      for (let attempt = 0; ; attempt++) {
        // No answer in about two minutes means the server gave up: stop "thinking" and say so (not AbortSignal.any: older phone browsers lack it).
        const attemptCtl = new AbortController();
        const relay = () => attemptCtl.abort();
        ctl.signal.addEventListener("abort", relay);
        const deadline = window.setTimeout(relay, 130_000);
        try {
          response = await fetch("/api/assistant", { method: "POST", signal: attemptCtl.signal, headers: { "Content-Type": "application/json" }, body });
          data = (await response.json()) as AssistantReply;
        } finally {
          window.clearTimeout(deadline);
          ctl.signal.removeEventListener("abort", relay);
        }
        if (response.status !== 409 || (data as { code?: string }).code !== "busy" || attempt >= BUSY_RETRIES) break;
        await new Promise((resolve) => window.setTimeout(resolve, BUSY_RETRY_MS));
        if (ctl.signal.aborted) return;
      }
      if (!response.ok) {
        // Nothing was answered: take the message back out of the thread and put the draft back.
        // The server's own text is English: the chat shows its localized line for the code it knows, never the raw text.
        const code = (data as { code?: string }).code;
        undoSend(code === "llm_unavailable" ? t.aiDown : code === "busy" ? t.busyNow : code === "budget" ? t.resting : lang === "en" ? (data.error ?? t.wrong) : t.wrong);
        return;
      }
      setChatId(data.chatId);
      rememberChat(data.chatId);
      // The model can move the start (set_start); the box and map must follow, or the next message would undo it.
      const so = data.state.origin;
      if (so && !walkingRef.current && (!sendOrigin || Math.abs(so.lat - sendOrigin.lat) > 1e-6 || Math.abs(so.lng - sendOrigin.lng) > 1e-6)) onSetOrigin(so);
      setMessages((m) => [...m, { role: "assistant", content: data.reply }]);
      setPlaces(data.state.candidates);
      setWalkParams({ focus: data.state.params.focus, theme: data.state.params.theme });
      setFocusRemoved(Boolean(data.state.params.focus?.off));
      if (tapped.length) void focusMemory.reload();
      removedPrimaryRef.current = false;
      setWalkAccess(data.state.params.access);
      removedAccessRef.current = false;
      onPlacesChange(mentionedPlaces(data.reply, data.state.candidates).map((c) => toAttraction(c)));
      setStatedLimits({
        timeMinutes: data.state.params.timeMinutes ?? null,
        radiusKm: data.state.params.radiusKm ?? null,
        endDistanceKm: data.state.params.endDistanceKm ?? null,
        maxWalkKm: data.state.params.maxWalkKm ?? null,
      });
      setLimitsOpen(data.askLimits === true);
      setAskPace(data.paceKnown === false && defaults.paceMinPerKm === undefined);
      setChoices(data.choices ?? []);
      setMemoryCards((data.proposedMemory ?? []).slice(0, 2).map((memory) => ({ memory, status: "open" as const })));
      if (data.action) {
        const { params, stops } = data.action;
        const built = onBuild({
          origin: data.action.origin,
          timeExplicit: data.action.timeStated === true,
          availableMinutes: params.timeMinutes ?? NO_LIMIT_MINUTES,
          paceExplicit: data.action.paceStated === true,
          endExplicit: data.action.endStated === true,
          ...(data.action.excludedCategories?.length ? { excludedCategories: data.action.excludedCategories } : {}),
          ...(params.appLoop && params.endDistanceKm === 0 ? { appLoop: true } : {}),
          walkingPaceMinPerKm: (params.paceMinPerKm ?? DEFAULT_PACE) * (params.access ? ACCESS_PROFILES[params.access].paceFactor : 1),
          radiusMeters: (params.radiusKm ?? NO_LIMIT_RADIUS_KM) * 1000,
          maxEndDistanceFromOriginMeters:
            params.endDistanceKm === undefined ? undefined : params.endDistanceKm * 1000,
          stops: stops.map((c) => toAttraction(c, params)),
          fixedOrder: data.action.ordered === true,
          geometry: data.action.geometry,
          routeRules: {
            noRepeat: params.noRepeat,
            avoidStreets: params.avoidStreets,
            avoidDangerous: params.avoidDangerous,
            stayInArea: params.stayInArea,
            ...(data.action.restMin ? { restMinutes: data.action.restMin } : {}),
            ...(params.access ? { access: params.access, ...(data.state.accessFrom ? { accessFrom: data.state.accessFrom } : {}), ...(params.maxGradePct ? { maxGradePct: params.maxGradePct } : {}) } : {}),
          },
        });
        // Not awaited: the chat stops waiting as before. If the route could not be built, say so instead of leaving "extended" standing.
        void Promise.resolve(built).then((shown) => {
          if (shown !== false) return;
          const he = /[\u0590-\u05FF]/.test(data.reply);
          setMessages((m) => [...m, { role: "assistant", content: he ? "⚠ המפה לא עודכנה: לא הצלחתי לבנות את המסלול החדש. לנסות שוב?" : "⚠ The map was not updated: the new route could not be built. Try again?" }]);
        });
      }
      void refreshChats();
    } catch {
      if (ctl.signal.aborted) return; // undone by the walker
      setError(t.unreachable);
    } finally {
      // Only the newest send may clear the waiting state; an undone one already did.
      if (inflight.current?.ctl === ctl) {
        inflight.current = null;
        setPending(false);
      }
    }
  };

  // An empty chat shows what is remembered, which is what the first message will use.
  const heldFocus = activeFocus(walkParams);
  const shownFocus = heldFocus ?? (chatId === null && !focusRemoved && focusMemory.memory?.types.length ? focusMemory.memory : null);

  const saveFocus = async (change: { types?: FocusType[]; strict?: boolean }) => {
    const next = await focusMemory.save(change);
    if (!next) return false;
    // An open chat that did not get its types from typed words follows the new choice, as the server will.
    if (heldFocus && heldFocus.from !== "words") setWalkParams((p) => ({ theme: next.types.includes("food_markets") ? p.theme : undefined, focus: next.types.length ? { types: next.types, strict: next.strict, from: "memory" } : undefined }));
    return true;
  };

  const canSend = text.trim().length > 0 || images.length > 0 || themes.length > 0;
  const sendDisabled = !hydrated || pending || isBuilding || !canSend;
  const micButton = mic.supported ? (
    <button
      type="button"
      onClick={() => {
        if (mic.listening) return mic.stop();
        dictationBase.current = text.trim();
        mic.start();
      }}
      aria-label={mic.listening ? t.stopDictation : t.dictate}
      aria-pressed={mic.listening}
      title={mic.listening ? t.stopDictation : t.dictate}
      className={`${BTN_ALT_SM} !w-11 shrink-0 !px-0 ${mic.listening ? "animate-pulse !border-terra !bg-terra !text-on-accent" : ""}`}
    >
      <MicIcon />
    </button>
  ) : null;
  const imageButton = (
    <button
      type="button"
      disabled={images.length >= MAX_IMAGES}
      onClick={() => fileInputRef.current?.click()}
      aria-label={t.addImage}
      title={t.addImage}
      className={`${BTN_ALT_SM} !w-11 shrink-0 !px-0`}
    >
      <ImageIcon />
    </button>
  );
  const modelButton = (
            <button
    type="button"
    aria-expanded={modelOpen}
    onClick={() => setModelOpen((v) => !v)}
    className={`${BTN_ALT_SM} !w-auto shrink-0 !px-3 ${planMode ? "tk-model " : "!text-[14px] "}${modelOpen ? "!border-terra !text-terra" : ""}`}
            >
    {modelChoiceLabel(defaults, lang)}
    {planMode ? <svg aria-hidden className="tk-model-chev" width="11" height="7" viewBox="0 0 12 8"><path d="M1 1.5 6 6.5l5-5" /></svg> : null}
            </button>
  );

  const startPanelEl = (
    <div ref={startPanelRef} hidden={(fullScreen || planMode) && !startOpen} className={planMode && startOpen ? "r58-overlay" : undefined} dir={lang === "he" ? "rtl" : "ltr"}>
      {planMode && startOpen ? <button type="button" tabIndex={-1} aria-label={lang === "he" ? "סגירה" : "Close"} className="r58-scrim" onClick={() => setStartOpen(false)} /> : null}
      <div className={planMode && startOpen ? "r58-sheet" : "contents"} role={planMode && startOpen ? "dialog" : undefined} aria-modal={planMode && startOpen ? true : undefined} aria-label={planMode && startOpen ? (lang === "he" ? "נקודת התחלה" : "Starting point") : undefined}>
        {planMode && startOpen ? (
          <>
            <span className="grip" aria-hidden />
            <div className="sheetHead">
              <h2>{lang === "he" ? "נקודת התחלה" : "Starting point"}</h2>
              <button type="button" aria-label={lang === "he" ? "סגירה" : "Close"} className="r58-round" onClick={() => setStartOpen(false)}><R58Icon name="close" /></button>
            </div>
          </>
        ) : null}
        <StartLocationPicker
          origin={origin}
          onPick={(c, source) => {
            onSetOrigin(c, source);
            if (planMode) setStartOpen(false);
          }}
          onApproximate={onFocusArea}
          lang={lang}
          sheet={planMode}
          onChooseOnMap={onChooseOnMap ? () => { setStartOpen(false); onChooseOnMap(); } : undefined}
        />
      </div>
    </div>
  );

  return (
    <div
      className={`@container overflow-clip bg-cream font-app-sans ${fullScreen ? "tk-chat-full" : planMode ? "tk-plan-chat" : `relative ${walking ? "rounded-[14px] shadow-tk-soft" : "-mx-4 border-b border-tk-hair"}`}`}
      {...(fullScreen ? { role: "dialog", "aria-modal": true, "aria-label": t.title } : {})}
      style={fullScreen && visible ? ({ "--tk-vv-top": `${visible.top}px`, "--tk-vv-h": `${visible.height}px` } as CSSProperties) : undefined}
    >
      {fullScreen ? (
        <div data-testid="chat-full-header" className="flex shrink-0 items-center gap-2 border-b border-tk-hair px-3 py-1.5">
          <button ref={fullButtonRef} type="button" aria-label={FULL_LABEL[lang].exit} className={PILL} onClick={() => setFull(false)}>
            <CollapseIcon className="h-4 w-4" />
            {FULL_HEAD[lang].back}
          </button>
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-tk-ink">{t.title}</span>
          <button type="button" aria-expanded={startOpen} className={`${PILL} max-w-[42%]`} onClick={() => setStartOpen((v) => !v)}>
            <span aria-hidden className="tk-champagne-ring" />
            <span className="truncate">{origin ? FULL_HEAD[lang].chosen : FULL_HEAD[lang].start}</span>
          </button>
          <button type="button" aria-label={FULL_HEAD[lang].menu} aria-expanded={menuOpen} className={`${PILL} !px-3.5`} onClick={() => setMenuOpen((v) => !v)}>
            ⋯
          </button>
        </div>
      ) : null}
      <div hidden={planMode || (fullScreen && !menuOpen)} className={`${planMode || (fullScreen && !menuOpen) ? "!hidden " : ""}flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-y border-tk-hair bg-tk-bar px-4 py-2`}>
        <span className="whitespace-nowrap text-[15px] font-semibold text-tk-ink">
          {t.title}
        </span>
        <div className="flex grow items-center gap-[12px] whitespace-nowrap text-[14px] leading-none text-tk-body">
          <button type="button" className="underline decoration-1 underline-offset-[2px] hover:text-tk-ink" onClick={() => setShowChats((v) => !v)}>
            {t.chats(chats.length)}
          </button>
          <button type="button" className="underline decoration-1 underline-offset-[2px] hover:text-tk-ink" onClick={newChat}>
            {t.newChat}
          </button>
          {/* Not during a walk: clearing would end it. */}
          {!walking && !pending && (messages.length > 0 || walkReady) && (
            <button
              type="button"
              className="tk-btn tk-btn-secondary tk-btn-sm !w-auto gap-1.5"
              onClick={() => {
                newChat();
                onClear?.();
              }}
            >
              <CloseIcon className="h-4 w-4" />
              {t.clear}
            </button>
          )}
          {mic.supported ? (
            <button
              type="button"
              disabled={mic.listening}
              onClick={() => setMicLang(shownMicLang === "he" ? "en" : "he")}
              aria-label={shownMicLang === "he" ? t.dictHe : t.dictEn}
              title={shownMicLang === "he" ? t.dictHe : t.dictEn}
              className="min-h-[22px] font-semibold underline decoration-1 underline-offset-[2px]"
            >
              {shownMicLang === "he" ? "עב" : "EN"}
            </button>
          ) : null}
          <button
            type="button"
            aria-label={t.settingsAria}
            aria-expanded={settingsOpen}
            className={`ms-auto flex min-h-[22px] items-center gap-1.5 transition-colors ${
              settingsOpen ? "text-tk-send" : "text-tk-body hover:text-tk-send"
            }`}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <SlidersIcon className="h-[18px] w-[18px]" />
            {t.settingsTitle}
          </button>
        </div>
      </div>

      <div className={fullScreen ? "tk-chat-full-body" : planMode ? "tk-plan-chat" : "pb-[13px]"}>
        {/* Phone Plan (round 58): the start chooser is a sheet. It stays mounted (it finds the walker's position once), only shown when asked. */}
        {planMode && hydrated && typeof document !== "undefined" ? createPortal(startPanelEl, document.body) : startPanelEl}
        {!planMode && settingsOpen && (
          <div className="mx-[17px] mt-[8px]">
            <AssistantSettings defaults={defaults} onChange={setDefaults} lang={lang} focus={focusMemory.memory} onFocusSave={saveFocus} />
          </div>
        )}

        {!planMode && showChats && (
          <ul className="mx-[17px] mt-[8px] max-h-40 space-y-1 overflow-y-auto rounded-[10px] border border-tk-line bg-tk-bubble p-1">
            {chats.length === 0 && <li className="px-2 py-1 text-xs text-charcoal/50">{t.noChats}</li>}
            {chats.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl px-2 py-1 hover:bg-cream/70">
                <button
                  type="button"
                  dir="auto"
                  className={`flex-1 truncate text-start text-sm ${c.id === chatId ? "font-semibold text-terra" : ""}`}
                  onClick={() => void openChat(c.id)}
                >
                  {c.title}
                </button>
                <button
                  type="button"
                  aria-label={t.deleteChat}
                  className="flex h-6 w-6 items-center justify-center text-charcoal/50 hover:text-red-600"
                  onClick={() => void deleteChat(c.id)}
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className={planMode ? "tk-plan-chat" : "tk-chat-box mx-[12px] mt-[10px] flex flex-col rounded-[12px] border-[1.5px] border-[var(--tk-ctl)]"} data-testid="assistant-chat-box"
          ref={boxRef}
        >
        {onFullScreenChange && !fullScreen && !planMode ? (
          // Inside the box, so full screen is entered from the chat itself. Leaving it is in the full-screen header.
          <button
            ref={fullButtonRef}
            type="button"
            aria-label={FULL_LABEL[lang].enter}
            className={`${PILL} mx-[8px] mt-[6px] self-end`}
            onClick={() => setFull(true)}
          >
            <ExpandIcon className="h-4 w-4" />
            {FULL_LABEL[lang].short}
          </button>
        ) : null}
        <div className={planMode ? "tk-plan-chat" : "relative min-h-[120px] flex-1"}>
        <div
          ref={listRef}
          data-testid="assistant-messages"
          data-sheet-scroll
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
            if (atBottomRef.current) setShowNewest(false);
          }}
          // Out of the flow, so the messages never size the box. At either end a swipe carries on into the page.
          className={planMode ? "tk-plan-chat" : "absolute inset-0 touch-pan-y overflow-y-auto px-[8px]"}
        >
          {/* At least as tall as the list, so the empty chat's cards can sit at its end. An auto margin, not justify-end: overflow stays scrollable. */}
          <div data-lang={lang} className={planMode ? "tk-exchange flex flex-col gap-2" : "flex min-h-full flex-col space-y-2 py-[8px]"}>
          {messages.map((m, i) => (planMode && i !== answerIdx && !(i === answerIdx - 1 && m.role === "user") ? null : (
            <div
              key={i}
              data-role={m.role}
              dir="auto"
              data-last-message={i === messages.length - 1 ? "" : undefined}
              title={copiedAt === i ? undefined : t.clickToCopy}
              onClick={(e) => {
                // A drag-selection or a click on a place link keeps its own meaning; a plain click copies the message.
                if (window.getSelection()?.toString() || (e.target as HTMLElement).closest("button, a")) return;
                void navigator.clipboard?.writeText(m.content).then(() => {
                  setCopiedAt(i);
                  window.setTimeout(() => setCopiedAt((cur) => (cur === i ? null : cur)), 1200);
                });
              }}
              className={`relative cursor-pointer whitespace-pre-wrap px-[14px] py-[9px] text-[15px] leading-[1.55] ${planMode ? "tk-arrive " : ""}${
                m.role === "user"
                  ? "ms-8 rounded-[13px] rounded-br-[4px] bg-tk-ink text-tk-card"
                  : `${planMode ? "" : "me-8 "}rounded-[13px] rounded-bl-[4px] bg-tk-bubble text-tk-body shadow-[0_2px_6px_rgba(110,80,50,0.12)]`
              }`}
            >
              {planMode && m.role === "assistant" ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/images/traike/guide-avatar.jpg" alt="" aria-hidden className="tk-guide-avatar dark:hidden" />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/images/traike/guide-avatar-night.jpg" alt="" aria-hidden className="tk-guide-avatar hidden dark:block" />
                </>
              ) : null}
              {m.role === "assistant" ? renderMessage(m.content, places, onFocusPlace) : m.content}
              {m.role === "assistant" && canSpeak && (
                <button
                  type="button"
                  aria-label={speakingIdx === i ? t.stopReading : t.readAloud}
                  title={speakingIdx === i ? t.stopReading : t.readAloud}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (speakingIdx === i) {
                      stopSpeaking();
                      setSpeakingIdx(null);
                      return;
                    }
                    stopSpeaking();
                    setSpeakingIdx(speak(m.content, textLang(m.content), true) ? i : null);
                  }}
                  className="mt-1 block opacity-60 hover:opacity-100"
                >
                  {speakingIdx === i ? <StopIcon className="h-[18px] w-[18px]" /> : <SpeakerIcon className="h-[18px] w-[18px]" />}
                </button>
              )}
              {copiedAt === i && <span className="absolute -top-2 end-2 rounded-full bg-tk-ink px-2 text-[10px] text-tk-card">{t.copied}</span>}
            </div>
          )))}
          {limitsOpen && !pending && (
            <LimitsBox
              disabled={pending}
              lang={lang}
              defaults={defaults}
              askPace={askPace}
              initial={statedLimits}
              onConfirm={(l) => {
                if (l.paceMinPerKm) setDefaults({ paceMinPerKm: l.paceMinPerKm });
                void send(null, { message: describeLimits(l), limits: l });
              }}
            />
          )}
          {!pending &&
            memoryCards.map((card, i) => (
              <div key={i} dir="auto" role="group" aria-label={mc.title} className="me-8 space-y-1.5 rounded-[13px] border-[1.5px] border-terra/40 bg-cream px-[14px] py-[10px] text-[15px] text-tk-body">
                <p className="font-semibold text-tk-ink">{mc.title}</p>
                <p>
                  «<bdi>{card.memory.text}</bdi>»
                </p>
                {card.memory.kind === "fact" && card.memory.replaces ? (
                  <p className="text-[13px] text-charcoal/70">
                    {mc.instead}: «<bdi>{card.memory.replaces}</bdi>»
                  </p>
                ) : null}
                {card.status === "open" || card.status === "saving" ? (
                  <div className="flex gap-2 pt-1">
                    <button type="button" disabled={card.status === "saving"} onClick={() => void saveMemory(i)} className="min-h-11 rounded-[10px] bg-tk-ink px-4 text-[14px] font-semibold text-tk-card disabled:opacity-60">
                      {mc.yes}
                    </button>
                    <button type="button" onClick={() => setMemoryCards((cur) => cur.map((c, j) => (j === i ? { ...c, status: "declined" } : c)))} className="min-h-11 rounded-[10px] border-[1.5px] border-terra bg-cream px-4 text-[14px] font-semibold text-tk-check">
                      {mc.no}
                    </button>
                  </div>
                ) : card.status === "consent" ? (
                  <div className="space-y-1.5">
                    <p className="text-[13px] text-charcoal/70">{mc.needConsent}</p>
                    <button type="button" onClick={() => void saveMemory(i, true)} className="min-h-11 rounded-[10px] bg-tk-ink px-4 text-[14px] font-semibold text-tk-card">
                      {mc.enable}
                    </button>
                  </div>
                ) : (
                  <p className="text-[13px] text-charcoal/60">{card.status === "saved" ? mc.saved : card.status === "declined" ? mc.declined : mc.notSaved}</p>
                )}
              </div>
            ))}
          {choices.length > 0 && !pending && (
            <div className="flex flex-wrap gap-2">
              {choices.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="min-h-11 rounded-[10px] border-[1.5px] border-terra bg-cream px-3 text-[14px] font-semibold text-tk-check"
                  onClick={() => void send(null, { message: c })}
                >
                  {c}
                </button>
              ))}
            </div>
          )}
          {pending && <p className="text-[13px] text-charcoal/60"><ThinkingDots label={t.thinking} /></p>}
          {messages.length === 0 && !pending && !isBuilding && (
            // Theme shortcuts, only in an empty chat, just above the composer; typing still works.
            <div className={planMode ? "tk-tiles is-cats" : "mt-auto grid grid-cols-2 gap-[7px]"} data-testid="assistant-themes">
              {THEMES.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  aria-pressed={planMode ? undefined : themes.includes(th.id)}
                  // Round 58 (phone Plan): a tap sends the vibe, with whatever is already typed. Elsewhere the chips still toggle.
                  onClick={() => planMode ? void send(null, { message: [th.message[lang], text.trim()].filter(Boolean).join(". "), primary: [th.type], clearText: true }) : setThemes((cur) => (cur.includes(th.id) ? cur.filter((l) => l !== th.id) : [...cur, th.id]))}
                  className={planMode ? "tk-tile" : `${chipCell(themes.includes(th.id))} min-w-0 !justify-start gap-2 pe-2 ps-1.5 text-[15px]`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={th.image} alt="" aria-hidden className={planMode ? "" : "h-[30px] w-[30px] shrink-0 rounded-[6px] object-cover"} />
                  {planMode ? <span className="tk-cat-foot">{(() => { const I = THEME_ICON[th.type] ?? PinIcon; return <I className="h-5 w-5 shrink-0" />; })()}<span className="grow">{th.label[lang]}</span><svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="tk-cat-chev h-5 w-5 shrink-0 rtl:-scale-x-100"><path d="M9 5l7 7-7 7" /></svg></span> : th.label[lang]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => inputRef.current?.focus()}
                className={planMode ? "tk-tile is-own" : `${chipCell(false)} min-w-0 !justify-start gap-2 !border-dashed bg-transparent text-[15px]`}
              >
                {planMode ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/images/traike/accessories/signpost.png" alt="" aria-hidden className="tk-cat-own" />
                    <span className="tk-cat-foot"><PlanIcon className="h-5 w-5 shrink-0" /><span className="grow">{t.customWalk}</span><svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="tk-cat-chev h-5 w-5 shrink-0 rtl:-scale-x-100"><path d="M9 5l7 7-7 7" /></svg></span>
                  </>
                ) : (
                  <>
                    <PlanIcon className="h-5 w-5 shrink-0" />
                    {t.customWalk}
                  </>
                )}
              </button>
            </div>
          )}
          {planMode && messages.length === 0 && !pending && !isBuilding ? (
            <button type="button" className="r58-skip" onClick={() => void send(null, { message: PLAN_COPY[lang].noPreference })}>
              {PLAN_COPY[lang].noPreference}
              <R58Icon name="next" size="sm" className="r58-fwd" />
            </button>
          ) : null}
          </div>
        </div>
        {showNewest && !planMode && (
          <button
            type="button"
            onClick={() => {
              const list = listRef.current;
              if (list) list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
              atBottomRef.current = true;
              setShowNewest(false);
            }}
            className="absolute bottom-2 start-1/2 flex min-h-9 -translate-x-1/2 items-center gap-1 rounded-full bg-tk-ink px-3 text-[13px] font-semibold text-tk-card shadow-[0_2px_6px_rgba(110,80,50,0.25)] rtl:translate-x-1/2"
          >
            <ChevronDownIcon className="h-4 w-4" />
            {t.newMessages}
          </button>
        )}
        </div>

        {(error || mic.error) && <p className="px-[8px] pt-1 text-[13px] text-red-700">{error ?? mic.error}</p>}

        {(shownFocus || walkAccess) && !walking ? (
          <div className="mx-[8px] mt-[6px] flex shrink-0 flex-wrap gap-2">
            {shownFocus ? (
              <button
                type="button"
                data-testid="focus-pill"
                aria-label={`${REMOVE_PRIMARY[lang]}: ${focusPillNames(shownFocus, walkParams.theme, lang)}`}
                disabled={pending}
                className={`${PILL} !shrink max-w-full text-start`}
                onClick={() => {
                  // This chat only: what is remembered stays.
                  removedPrimaryRef.current = true;
                  setFocusRemoved(true);
                  setWalkParams({});
                }}
              >
                <span className="min-w-0">
                  {FOCUS_PREFIX[lang][shownFocus.strict ? "only" : "lead"]}: {focusPillNames(shownFocus, walkParams.theme, lang)}
                </span>
                <CloseIcon className="h-4 w-4 shrink-0" />
              </button>
            ) : null}
            {walkAccess ? (
              <button
                type="button"
                data-testid="access-pill"
                aria-label={`${REMOVE_ACCESS[lang]}: ${ACCESS_LABEL[lang][walkAccess]}`}
                disabled={pending}
                className={PILL}
                onClick={() => {
                  removedAccessRef.current = true;
                  setWalkAccess(undefined);
                }}
              >
                {ACCESS_LABEL[lang][walkAccess]}
                <CloseIcon className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ) : null}
        {walkReady && !pending && !isBuilding && !planMode && (
          <div data-testid="assistant-walk-actions" className="mx-[8px] mt-[6px] grid shrink-0 grid-cols-2 gap-2 pb-[6px]">
            <Button onClick={() => onStart(false)}>{t.startWalk}</Button>
            <Button variant="secondary" onClick={() => onStart(true)}>
              {t.simulate}
            </Button>
          </div>
        )}
        <form ref={formRef} onSubmit={(e) => void send(e)} className={planMode ? "tk-dock sticky bottom-0 z-20 -mx-4 shrink-0 space-y-0" : "shrink-0 space-y-[6px] border-t border-tk-hair bg-cream px-[8px] pb-[8px] pt-[6px]"}>
          {modelOpen && <ModelChoice defaults={defaults} onChange={setDefaults} lang={lang} className="rounded-xl border border-charcoal/10 bg-paper p-3" />}
          <div className={planMode ? "tk-dock-row flex-wrap" : "flex flex-wrap items-center gap-[7px]"}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void addImages([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            {planMode ? null : imageButton}
            {images.map((src, i) => (
              <span key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" className="h-[34px] w-[34px] rounded-[5px] object-cover" />
                <button
                  type="button"
                  aria-label={t.removeImage}
                  onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}
                  className="absolute -right-[6px] -top-[6px] flex h-[18px] w-[18px] items-center justify-center rounded-full bg-tk-ink text-on-accent"
                >
                  <CloseIcon className="h-[10px] w-[10px] [&_path]:[stroke-width:2.6]" />
                </button>
              </span>
            ))}
            {!planMode ? micButton : null}
            {planMode ? <span className="grow" /> : null}
            {!planMode ? modelButton : null}
          </div>
          <div className={planMode ? "tk-dock-row !items-end tk-compose" : "flex items-end gap-[8px]"}>
            {planMode ? (
              // The existing "more" button, now a round "+" beside the field (the start side, like iMessage). Same action, same label.
              <button type="button" data-testid="more-open" aria-label={t.more} title={t.more} aria-haspopup="dialog" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)} className="tk-plus">
                <svg aria-hidden viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            ) : null}
            <div className={planMode ? "tk-field" : "contents"}>
            {planMode ? imageButton : null}
            <textarea
              ref={inputRef}
              // An empty field has no text for "auto" to read, so it falls back to LTR and cuts the start of the Hebrew placeholder.
              dir={text ? "auto" : lang === "he" ? "rtl" : "ltr"}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
                if (files.length) {
                  e.preventDefault();
                  void addImages(files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              rows={1}
              disabled={!hydrated}
              placeholder={planMode ? (walkReady || messages.length > 0 ? PLAN_COPY[lang].changeWalk : PLAN_COPY[lang].tryPrompt) : t.placeholder}
              className={`block max-h-[92px] min-h-12 min-w-0 flex-1 resize-none [field-sizing:content] px-3 py-[10px] text-[16px] leading-[1.5] text-tk-ink placeholder:text-charcoal/50 ${planMode ? "tk-field-input bg-transparent focus:outline-none" : "rounded-[10px] border-[1.5px] border-[var(--tk-ctl)] bg-cream focus:outline-2 focus:outline-offset-1 focus:outline-forest"}`}
            />
            {planMode && !canSend ? micButton : null}
            {planMode && (canSend || !micButton) ? (
              <button type="submit" disabled={sendDisabled} aria-label={isBuilding ? t.building : !hydrated ? t.loading : t.send} title={t.send} className="tk-send-round">
                <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
              </button>
            ) : null}
            </div>
            <button
              hidden={planMode}
              type="submit"
              disabled={sendDisabled}
              className={planMode ? "tk-send" : "block h-12 shrink-0 rounded-full px-5 bg-terra text-[16px] font-semibold leading-none text-on-accent shadow-[0_3px_0_var(--tk-lip)] transition-colors hover:bg-terra/90 active:translate-y-[2px] active:shadow-[0_1px_0_var(--tk-lip)] disabled:cursor-not-allowed disabled:bg-terra/40 disabled:shadow-none"}
            >
              {isBuilding ? t.building : !hydrated ? t.loading : t.send}
            </button>
            {pending && (
              <button
                type="button"
                onClick={() => undoSend()}
                aria-label={t.stop}
                title={t.stop}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-tk-ink text-tk-card transition-opacity hover:opacity-85"
              >
                <span aria-hidden className="block h-[13px] w-[13px] rounded-[2px] bg-current" />
              </button>
            )}
          </div>
        </form>
        {planMode ? (
          <>
          <MoreSheet open={moreOpen} onClose={closeMore} title={t.more} closeLabel={t.moreClose} dir={lang === "he" ? "rtl" : "ltr"}>
            <MoreGroup title={t.groupChat}>
              <MoreRow icon={<R58Icon name="plus" />} label={t.newChat} chevron onClick={() => { newChat(); closeMore(); }} />
              <MoreRow icon={<R58Icon name="history" />} label={t.pastChats} value={chats.length} chevron onClick={() => setChatsSheet(true)} />
              {onFullScreenChange ? <MoreRow icon={<R58Icon name="expand" />} label={FULL_LABEL[lang].enter} chevron onClick={() => { closeMore(); setFull(true); }} /> : null}
            </MoreGroup>
            <MoreGroup title={t.groupRoute}>
              {moreRoute ? moreRoute(closeMore) : null}
              <MoreRow icon={<R58Icon name="tune" />} label={PLAN_COPY[lang].advanced} chevron onClick={() => setAdvancedSheet(true)} />
              <MoreRow icon={<R58Icon name="spark" />} label={MODEL_COPY[lang].title} value={`${MODEL_COPY[lang].models[defaults.model ?? "regular"]}, ${MODEL_COPY[lang].depths[defaults.depth ?? "auto"]}`} chevron onClick={() => setModelSheet(true)} testId="more-model" />
            </MoreGroup>
            <MoreGroup title={t.groupSettings}>
              {moreSettings?.(closeMore)}
              {mic.supported ? (
                <MoreRow icon={<R58Icon name="mic" />} label={t.dictLang}>
                  <MoreSeg label={t.dictLang} value={shownMicLang} onChange={(id) => setMicLang(id === "en" ? "en" : "he")} items={[{ id: "he", label: "עברית", aria: t.dictHe }, { id: "en", label: "EN", aria: t.dictEn }]} />
                </MoreRow>
              ) : null}
              {moreSettingsTail?.(closeMore)}
              <MoreRow icon={<R58Icon name="walk" />} label={t.prefsAndWalk} chevron testId="more-prefs" onClick={() => { closeMore(); window.history.pushState(null, "", "/app?view=me&page=walk"); }} />
              {prefsOpen ? (
                <div className="tk-more-panel space-y-3">
                  <AssistantSettings defaults={defaults} onChange={setDefaults} lang={lang} focus={focusMemory.memory} onFocusSave={saveFocus} />
                  {morePrefs}
                </div>
              ) : null}
            </MoreGroup>
          </MoreSheet>
          <ChatsSheet open={chatsSheet} onClose={() => setChatsSheet(false)} lang={lang} chats={chats} chatId={chatId} onOpenChat={(id) => { void openChat(id); closeMore(); }} onDeleteChat={(id) => void deleteChat(id)} onNewChat={() => { newChat(); closeMore(); }} />
          <ModelSheet open={modelSheet} onClose={() => setModelSheet(false)} lang={lang} defaults={defaults} onChange={setDefaults} />
          <AdvancedSheet open={advancedSheet} onClose={() => setAdvancedSheet(false)} lang={lang} defaults={defaults} onChange={setDefaults} startLabel={originIsHere || !origin ? (lang === "he" ? "המיקום שלי" : "My location") : (lang === "he" ? "הנקודה שבחרת" : "The point you chose")} onStart={() => { setAdvancedSheet(false); closeMore(); setStartOpen(true); }} onFullPlanner={onFullPlanner ? () => { closeMore(); onFullPlanner(); } : undefined} onWalkSettings={() => { setAdvancedSheet(false); closeMore(); window.history.pushState(null, "", "/app?view=me&page=walk"); }} />
          </>
        ) : null}
        </div>

      </div>
    </div>
  );
}
