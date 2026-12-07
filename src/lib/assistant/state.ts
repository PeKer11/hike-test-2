import type { FocusType, WalkFocus } from "./focus";
import type { PlaceArea } from "@/lib/places/area-match";
import type { AttractionCategory, Coordinates } from "@/lib/types";
import type { WeeklyHours } from "@/lib/walk/opening-hours";
import type { Verdict } from "@/lib/walk/rule-verdict";
import type { Offer } from "./offers";
import { ROLE_MINUTES, type ThemeGap, type ThemeKind, type WalkTheme } from "./theme";

/** What the walker has said about the walk. Anything unset means "no limit". */
export interface WalkParams {
  timeMinutes?: number;
  radiusKm?: number;
  endDistanceKm?: number;
  /** Cap on the total distance walked (the whole route, not the distance from the start). */
  maxWalkKm?: number;
  paceMinPerKm?: number;
  /** Never walk the same street twice. */
  noRepeat?: boolean;
  /** The loop (endDistanceKm 0) and its noRepeat are the app's default for an open walk, not the walker's rule: they never refuse a build (default-shape.ts). Stored. */
  appLoop?: boolean;
  /** The walker said "not a loop" / one way: the default loop stays off for this chat. Stored. */
  noLoop?: boolean;
  /** Street names the walker does not want to walk along. */
  avoidStreets?: string[];
  /** Avoid roads OSM marks as unsafe on foot. */
  avoidDangerous?: boolean;
  /** Town the whole walk must stay inside (a name Nominatim can resolve, e.g. "Caesarea, Israel"). */
  stayInArea?: string;
  /** Streets the walk must pass along (one point on each becomes a stop with no visiting time). */
  viaStreets?: string[];
  /** Per-stop plans by candidate id: time to stay there, and how fast to walk the leg that arrives at it ("end" = the leg back). */
  stops?: Record<string, StopPlan>;
  /** When the walk starts (epoch ms) and the walker's time zone; needed for opening hours and every clock rule. */
  startAt?: number;
  timeZone?: string;
  /** UTC offset (minutes) of the place being walked, from Google; wins over the browser zone when they differ (a tourist's phone keeps its home zone). */
  placeOffsetMin?: number;
  /** The walk must be over by this clock time ("HH:MM", walker's zone). */
  endBy?: string;
  /** Rests: after so many minutes / km without a stop, for so long. */
  breaks?: BreakPlan;
  /** Meals that must fall inside a clock window. */
  meals?: MealWindow[];
  /** Order of the stops (first, last, ends at, a before b). */
  order?: StopOrder;
  /** Stroller or wheelchair: routes avoid steps and steep slopes, and the pace is slower. */
  access?: Access;
  maxGradePct?: number;
  /** Rough ground (km) the walker accepted for this walk by tapping a server chip. */
  acceptRoughKm?: number;
  /** Public transport: ride back from where the walk ends to the start. */
  transit?: { back?: boolean };
  /** "A food and markets walk", from the walker's words: enforced when stops are picked and built. */
  theme?: WalkTheme;
  /** The attraction types that lead this walk (remembered, tapped or typed); see focus.ts. */
  focus?: WalkFocus;
}

export { DEFAULT_PACE_MIN_PER_KM } from "@/lib/walk/pace";
import { fixedZone, tzOffsetMin } from "@/lib/walk/clock";
import type { Access } from "@/lib/walk/access";
import type { MealWindow } from "@/lib/walk/schedule-rules";
import type { StopOrder } from "@/lib/walk/stop-order";
import type { BreakPlan, StopPlan } from "@/lib/walk/timing";

/** Minutes spent at a stop, by kind of place. */
export function visitMinutes(category: string): number {
  if (category === "area") return 0; // a street the walk must pass: nothing to visit
  return category === "food" ? 45 : category === "museum" ? 60 : category === "park" || category === "nature" ? 25 : 30;
}

const VIEWPOINT_MINUTES = 15;

/** Minutes at this stop: on a themed walk by its role (a tasting is shorter than a meal), otherwise by kind of place. */
export function stopMinutes(c: Pick<Candidate, "category" | "themeKind" | "focus">, params: Pick<WalkParams, "theme" | "focus">): number {
  if (params.theme && c.themeKind) return ROLE_MINUTES[c.themeKind];
  // A viewpoint asked for as one is a look, not a visit.
  if (params.focus && c.category === "viewpoint" && c.focus?.includes("viewpoints")) return VIEWPOINT_MINUTES;
  return visitMinutes(c.category);
}

/**
 * The walk ENDS at this stop (end_at, or last on a walk that is not a loop) and it is a place to arrive at: somewhere
 * to sleep, an address, or a plain place. It is a destination, not a visit: no minutes there, a finish flag, not a number.
 * Attractions at the end keep their visit time.
 */
export function isDestinationStop(c: Pick<Candidate, "id" | "category" | "lodging" | "addressLike">, params: Pick<WalkParams, "order" | "endDistanceKm">): boolean {
  if (params.endDistanceKm === 0) return false;
  const ref = params.order?.endAt ?? params.order?.last;
  if (ref !== c.id) return false;
  // Only somewhere to sleep or an address: a spa or an aquarium that Google types as "other" is still a visit.
  return c.lodging === true || (c.category === "other" && c.addressLike === true);
}

/** Minutes at this stop, 0 at the walk's destination (see isDestinationStop). */
export function visitMinutesAt(c: Pick<Candidate, "id" | "category" | "lodging" | "addressLike" | "themeKind" | "focus">, params: Pick<WalkParams, "theme" | "focus" | "order" | "endDistanceKm">): number {
  return isDestinationStop(c, params) ? 0 : stopMinutes(c, params);
}

/** A real place Sol has seen. Sol only ever refers to it by `id`. */
export interface Candidate {
  id: string;
  name: string;
  coordinates: Coordinates;
  category: AttractionCategory | "area";
  /** The themed kind Google's own types give it; absent when it is none. */
  themeKind?: ThemeKind;
  /** The non-food attraction types Google's own types give it. */
  focus?: FocusType[];
  placeId: string;
  /** Somewhere to sleep (Google lodging types). Its category stays "other". */
  lodging?: boolean;
  /** Our own flag: arrived at, not visited (no kind, or an address). Derived at creation, so it outlives the Google types. */
  addressLike?: boolean;
  /** Google's main type (hotel, hostel...), for the stop's type line; dropped with the other Google content after a day. */
  googleType?: string;
  /** The walker named this place themselves (a search by name). */
  asked?: boolean;
  distanceMeters?: number;
  /** Google rating and the number of ratings behind it (assistant nearby search only; never shown on the map). */
  rating?: number;
  ratingCount?: number;
  /** False when Google says it is closed right now (a hint for the model, not a hard filter). */
  openNow?: boolean;
  /** Weekly opening hours (Google), for the opening-hours check. */
  hours?: WeeklyHours;
  /** Google says the entrance is step-free (true) or not (false); absent when unknown. */
  wheelchairEntrance?: boolean;
  /** Set for every Google place: the town in its address (emptied after a day, never shown to the model). */
  area?: PlaceArea;
  /** When the Google data above was fetched (epoch ms); see expireCandidates. */
  fetchedAt?: number;
}

const GOOGLE_CONTENT_TTL_MS = 24 * 60 * 60 * 1000;
const GOOGLE_COORDS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Google's terms: only place_id may be kept; lat/lng at most 30 days; other Places content (rating, hours,
 * accessibility) is not cacheable, so it is kept only for the day's chat and the place is dropped after 30 days.
 */
export function expireCandidates(candidates: Candidate[], now: number): Candidate[] {
  return candidates
    .filter((c) => c.fetchedAt === undefined || now - c.fetchedAt < GOOGLE_COORDS_TTL_MS)
    .map((c) => {
      if (c.fetchedAt === undefined || now - c.fetchedAt < GOOGLE_CONTENT_TTL_MS) return c;
      const { rating, ratingCount, openNow, hours, wheelchairEntrance, googleType, ...rest } = c;
      // The marker stays, empty: a Google place is never tested against a town outline instead.
      return rest.area ? { ...rest, area: { locality: [], sub: [] } } : rest;
    });
}

const RATING_PRIOR = 4.0;
const RATING_PRIOR_WEIGHT = 10;

/**
 * How good a place looks, 1-5, from its rating shrunk toward an average place so a 5.0 from two reviews does
 * not beat a 4.6 from two thousand. A place with no rating is an average one: unrated never loses to rated.
 */
export function placeScore(c: Pick<Candidate, "rating" | "ratingCount">): number {
  if (c.rating === undefined || !c.ratingCount) return RATING_PRIOR;
  return (c.rating * c.ratingCount + RATING_PRIOR * RATING_PRIOR_WEIGHT) / (c.ratingCount + RATING_PRIOR_WEIGHT);
}

/**
 * Everything the server needs between turns. The client stores it and sends it
 * back, so the endpoint stays stateless.
 */
export interface AssistantState {
  origin: Coordinates | null;
  params: WalkParams;
  /** Where params.access came from: a remembered fact, or this chat's own words. Decided in code and stored with the chat. */
  accessFrom?: "memory" | "words";
  /** The walker turned stroller / wheelchair routing off in this chat: it comes back only when they ask for it again. Stored. */
  accessOff?: boolean;
  /** Per turn, set by the route: may set_walk_params turn the mode on now (this chat named it, or the walker answers a question about it)? */
  accessAllowed?: boolean;
  candidates: Candidate[];
  /** Candidate ids the walker has agreed to. */
  chosen: string[];
  /** The walker has answered (or waived) time / radius / distance limits. */
  limitsSettled?: boolean;
  /** Kinds of place and places the walker said no to in this chat: never searched for, never built. Stored. */
  exclude?: { categories: AttractionCategory[]; placeIds: string[] };
  /** Places the walker already visited (saved and marked): find_nearby never offers them again. Rebuilt every turn. */
  avoid?: { placeIds: string[]; spots: Coordinates[] };
  /** Safety rules a tool call tried to drop: refused until the walker's next message is exactly the confirm button `label` ("armed"). */
  safetyClear?: { rules: string[]; armed: boolean; label?: string };
  /** Recent route checks (verdict + visiting order), so build_walk reuses what estimate_walk found. In-memory only (dropped before the state is stored or sent). All kept checks keep their route geometry. */
  checks?: Array<{ key: string; verdict: Verdict; orderIds: string[]; geometry?: Coordinates[] }>;
  /** The ways forward the server offered in its last reply; good for the walker's next message only. Stored. */
  offer?: Offer;
  /** The offer the walker is answering now, for accept_offer. In-memory only. */
  lastOffer?: Offer;
  /** What the theme search of this turn could not find, for the server's own sentence. In-memory only. */
  themeGap?: ThemeGap;
  /** This turn's walk has fewer of the chosen types than asked, or one type is missing. In-memory only. */
  focusShort?: { found: number; others: number; missing: FocusType[] };
  /** Sets of stops the app itself picked this turn (sorted ids): they pass the preferred-types floor. In-memory only. */
  appSets?: string[];
  /** The walker named another kind of place in this message. In-memory only. */
  otherAsked?: boolean;
  /** The day (walker's zone) the walker already answered "start later?": check_weather does not ask again. Stored. */
  weatherAnswer?: string;
  /** The walk on the map this turn, sent by the client. Never stored (asState copies only whitelisted fields). */
  current?: { ids: string[]; source: "plan" | "saved" | "walking"; totalMin?: number; remainingMin?: number; pace?: { plannedMinPerKm: number; measuredKmh?: number; spareMin?: number }; constraints?: { budgetLeftMin?: number; loop?: boolean; excludedCategories: AttractionCategory[] } };
  /** Mid-walk only: where the walk began, which is where a loop closes (`origin` is then the walker's position). Set every turn, never stored. */
  loopHome?: Coordinates;
  /** The walker's remembered facts, for what an offer may replace. Set every turn, never stored. */
  knownFacts?: string[];
  /** no_repeat was turned on only because the walker asked for a loop: clearing the loop clears it too. Stored. */
  noRepeatFromLoop?: boolean;
  /** Set when a tool changed the time limit this turn; the client then honours it mid-walk. Never stored. */
  timeSetThisTurn?: boolean;
  /** Set when the walker stated a pace/speed this turn; only then does a mid-walk build override the walk's own pace. Never stored. */
  paceSetThisTurn?: boolean;
  /** Set when the walker stated an end limit this turn ("back where I started"); only then does a mid-walk build apply it. Never stored. */
  endSetThisTurn?: boolean;
  /** This turn's build is the app's default loop: how much street it repeats, or that it had to be built without the loop. In-memory only. */
  appShape?: { repeatKm?: number; open?: boolean };
  /** The default loop was already tried and let go this call: do not apply it again. In-memory only. */
  appLoopTried?: boolean;
  /** Set when the walker added a "no X" this turn: a stop already on the walk no longer counts as theirs to keep. Never stored. */
  excludeSetThisTurn?: boolean;
}

export const EMPTY_STATE: AssistantState = {
  origin: null,
  params: {},
  candidates: [],
  chosen: [],
};

/** What a `build_walk` call asks the client to run through the existing planner. */
export interface BuildAction {
  type: "build";
  origin: Coordinates;
  params: WalkParams;
  stops: Candidate[];
  /** The walker stated an order for the stops; the walk must visit them exactly in that order. */
  ordered?: boolean;
  /** The route that was checked; the planner shows exactly this one when it is sent along. */
  geometry?: Coordinates[];
  /** Minutes of rest planned into the walk. */
  restMin?: number;
  /** The time limit was set this turn; mid-walk it means minutes from now. */
  timeStated?: boolean;
  paceStated?: boolean;
  /** An end limit ("back where I started", "finish within 2 km") was set this turn: mid-walk it applies to the rebuild. */
  endStated?: boolean;
  /** Kinds of place the walker said no to: the walk keeps them as its own constraint. */
  excludedCategories?: AttractionCategory[];
}

/** The zone every clock rule reads: the place's own offset when Google gave one and it differs from the walker's browser zone. */
export function zoneOf(params: Pick<WalkParams, "timeZone" | "placeOffsetMin">, nowMs: number = Date.now()): string | undefined {
  if (params.placeOffsetMin === undefined) return params.timeZone;
  // The place offset was read now, so compare it with the browser offset now; comparing at a walk start past a DST change would wrongly pick a fixed zone.
  const browser = params.timeZone ? tzOffsetMin(params.timeZone, nowMs) : null;
  return browser === params.placeOffsetMin && params.timeZone ? params.timeZone : fixedZone(params.placeOffsetMin);
}
