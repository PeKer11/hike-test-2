import { areaKey } from "@/lib/places/area-match";
import { categoryOfGoogleTypes, isAddressLike, isLodgingTypes } from "@/lib/places/google-kind";
import { fetchLittleKnown, type NotablePlace } from "@/lib/places/notable";
import { GOOGLE_PLACE_ID, storedFact, type ProposedMemory } from "@/lib/preferences/memory-proposal";
import { activeFocus, FOCUS_TYPES, cleanFocusTypes, FOCUS_RATING_BONUS, FOCUS_SEARCH, focusCategory, focusOfPlace, isGem, matchedTypes, minFocus, type FocusType } from "./focus";
import { searchNearbyPlaces, searchNearbyTypes, searchTextPlaces, type GooglePlace } from "@/lib/api/google-places-client";
import type { PlacesGate } from "@/lib/api/places-quota";
import { cleanUntrustedText, coarseCoords } from "@/lib/llm/sanitize";
import { redactForLog } from "@/lib/utils/redact";
import type { VariantRequest } from "@/lib/walks/variants";
import { ASSISTANT_TOOL_ARGS, MAX_NEARBY_RADIUS_M, parseToolArgs } from "./tool-schemas";
import type { ToolDef } from "@/lib/llm/providers/openai-tools";
import type { AttractionCategory, Coordinates } from "@/lib/types";
import { appUserAgent } from "@/lib/api/http-identity";
import { HAZARD_ATTRIBUTION, HAZARD_RADIUS_KM, hazardUrl, parseHazardCounts, seasonalNotes } from "@/lib/safety/nature-hazards";
import { activeWarnings, inSafetyCoverage, parseWarnings, SAFETY_ATTRIBUTION, SAFETY_FEED_URL, warningsAt } from "@/lib/safety/meteoalarm";
import { assessWalkWindow, endsAfterDark, FORECAST_ATTRIBUTION, forecastUrl, nextDryStart, parseForecast, parseSunrises, parseSunsets, suggestStart } from "@/lib/weather/forecast";
import { getMatrix } from "@/lib/api/ors-client";
import { haversineDistance, toOrsCoord } from "@/lib/utils/geo";
import { ACCESS_PROFILES, isAccess, routeModeFor } from "@/lib/walk/access";
import { formatClock, localTimeOnDay, nextLocalTime, parseHHMM, tzOffsetMin } from "@/lib/walk/clock";
import { bestOrderWithRules, type StopOrder } from "@/lib/walk/stop-order";
import { bestOrder, insideBoundary, pickSpread } from "@/lib/walk/loop-search";
import { fetchTownArea, fetchTownBoundary, fetchTownFootprint } from "@/lib/walk/town-boundary";
import { inArea, type PlaceArea, type TownArea } from "@/lib/places/area-match";
import { searchPlaces } from "@/lib/api/nominatim-client";
import { fetchForbiddenWays } from "@/lib/walk/forbidden-ways";
import { makeBudget, matrixCoolingDown, noteMatrixError, type RoutingBudget } from "@/lib/walk/routing-budget";
import { brokenKm, limitRules, makeVerdict, settled, type RuleResult, type Verdict } from "@/lib/walk/rule-verdict";
import { clampPace } from "@/lib/walk/pace";
import { legPace, MAX_DWELL_MIN, timeline, type BreakPlan, type StopPlan, type Timeline } from "@/lib/walk/timing";
import { formatRecalledWalks, type LoadWalks } from "./recall-walks";
import { scheduleFor } from "./schedule";
import { withTransitBack } from "./transit";
import { applyDefaultShape, dropAppLoop } from "./default-shape";
import { CLAIMS_A_ROUTE, CLOCK_RULES, DROP_FOR_RULE, drifted, giveUp, movedFrom, needsFreshCheck, renderOffer, type DraftOption, type Offer, type OfferDraft } from "./offers";
import { isHebrew } from "./safety-diff";
import { scheduleOf } from "@/lib/walk/schedule-rules";
import { closedOnArrival, judgeClock, loadEnv, needsRouteCheck, routeAndJudge, publicAlternatives, TURN_ROUTING_CALLS, type Judged } from "./route-check";

/** Rules set_walk_params will not drop in a single turn. */
const SAFETY_CLEAR = new Set(["access", "max_grade", "stay_in_area", "avoid_dangerous"]);

import {
  DEFAULT_PACE_MIN_PER_KM,
  visitMinutesAt,
  type AssistantState,
  type BuildAction,
  placeScore,
  type Candidate,
  type WalkParams,
  zoneOf,
} from "./state";
import { cleanTheme, CORE_NEVER, CORE_TYPES, MIN_RATING, MIN_RATING_COUNT, NEVER_THEME_PRIMARY, repeatsBackToBack, THEME_TYPES, themeKindOf, THEME_KINDS, tooManyMeals, type ThemeKind } from "./theme";

const CATEGORIES: AttractionCategory[] = [
  "food",
  "nature",
  "park",
  "museum",
  "landmark",
  "viewpoint",
  "religious",
  "shopping",
  "entertainment",
  "other",
];

/** Most results Sol ever sees from one tool call: keeps the prompt small. */
const MAX_RESULTS_TO_MODEL = 6;
const DEFAULT_NEARBY_RADIUS_M = 2000;
/** Most places one themed search adds to the chat: the stored list is capped. */
const MAX_THEME_ADDED = 24;
/** find_clean_walk: places considered, combinations scanned, and sets routed for real (each costs 1-2 routing calls). */
const SEARCH_POOL_CHOSEN = 12;
const SEARCH_POOL_MAX = 18;
/** A place with no rating counts as this (see placeScore); one star of rating is worth about this many metres of distance. */
const RATING_PRIOR_SCORE = 4.0;
const RATING_M_PER_STAR = 400;
/** Sets whose smallest gap between stops differs by less than this count as equally spread out, so rating decides. */
const SPACING_BUCKET_M = 150;
const SEARCH_COMBOS_MAX = 20000;
const SEARCH_ROUTE_BUDGET = 8;

export const ASSISTANT_TOOLS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "search_place",
      description:
        "Find one named place anywhere (a landmark, a venue, a city or neighbourhood). Use the full natural name incl. the city, e.g. 'Habima Theatre Tel Aviv'. Returns up to 3 candidates with ids.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_theme",
      description:
        "Sets the walk's main attraction type when the walker asks in words for a walk about food, markets, street food, restaurants or cafes and the limits show no `theme` yet. `only` true when they named nothing else. The server then allows only matching places as stops. Not for a question about where to eat, and not during a walk.",
      parameters: {
        type: "object",
        properties: { kinds: { type: "array", items: { type: "string", enum: ["market", "street_food", "meal", "cafe_sweets"] } }, only: { type: "boolean" } },
        required: ["kinds", "only"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_focus",
      description:
        "Sets the attraction types that lead this walk when the walker asks in words for such a walk and the limits show no `focus`: must_see, food_markets, viewpoints, nature_parks, hidden_gems. `only` true only when they said only. This chat only, never remembered. Not for a question about a place, and not during a walk.",
      parameters: {
        type: "object",
        properties: { types: { type: "array", items: { type: "string", enum: [...FOCUS_TYPES] } }, only: { type: "boolean" } },
        required: ["types", "only"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_theme_places",
      description:
        "When the limits show `focus` or `theme`: finds places of every chosen attraction type around the start in one call. Use it instead of find_nearby, then find_clean_walk. With `only`, no other kind may be a stop.",
      parameters: { type: "object", properties: { radius_m: { type: "number" } }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "find_nearby",
      description:
        "Find places of one kind (food, nature, park, museum, ...) around a point. `around` is a candidate id (e.g. a city you found) or omitted for the walk's start.",
      parameters: {
        type: "object",
        properties: {
          category: { type: "string", enum: CATEGORIES },
          around: { type: "string", description: "candidate id; omit for the start point" },
          radius_m: { type: "number" },
          count: { type: "number", description: "how many results (max 6)" },
          spread: { type: "boolean", description: "true to pick results spread across the whole area instead of the nearest ones; use it when the walker wants to see the whole town" },
        },
        required: ["category"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_stop_plan",
      description:
        "Per-stop wishes: how long to stay at a place (dwell_min, 0 = just pass by) and how fast to walk the leg that ARRIVES at it (pace: brisk | normal | stroll, or pace_min_per_km). Use id \"end\" for the leg back to the start of a loop. \"Fast to A, slowly at B\": A gets pace brisk, B gets more dwell_min (or stroll for the leg to B). Estimate again after changing it.",
      parameters: {
        type: "object",
        properties: {
          stops: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", description: "candidate id, or \"end\"" },
                dwell_min: { type: "number" },
                pace: { type: "string", enum: ["brisk", "normal", "stroll"] },
                pace_min_per_km: { type: "number" },
                arrive_after: { type: "string", description: "\"HH:MM\": not before this clock time" },
                arrive_before: { type: "string", description: "\"HH:MM\": not after this clock time" },
              },
              required: ["id"],
              additionalProperties: false,
            },
          },
          clear_ids: { type: "array", items: { type: "string" }, description: "ids whose plan to remove" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_stop_order",
      description:
        "Order wishes for the stops. Each ref is a candidate id, or \"kind:food\" / \"kind:park\" (the first stop of that kind). first / last = that stop opens / closes the walk; end_at = the walk ends there (not a loop); before = pairs where a comes before b (\"cafe before the park\"). clear removes all order wishes. The server keeps this order and says if it is not met.",
      parameters: {
        type: "object",
        properties: {
          first: { type: "string" },
          last: { type: "string" },
          end_at: { type: "string" },
          before: { type: "array", items: { type: "object", properties: { a: { type: "string" }, b: { type: "string" } }, required: ["a", "b"], additionalProperties: false } },
          clear: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_breaks",
      description:
        "Rest time inside the walk: rest_min minutes after every rest_every_min minutes or rest_every_km km walked without a stop (a stop at least that long counts as a rest). Meals: windows (from/to \"HH:MM\") that must hold a food stop of at least `minutes`. clear removes breaks and meals.",
      parameters: {
        type: "object",
        properties: {
          rest_min: { type: "number" },
          rest_every_min: { type: "number" },
          rest_every_km: { type: "number" },
          meals: { type: "array", items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, minutes: { type: "number" } }, required: ["from", "to", "minutes"], additionalProperties: false } },
          clear: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_clock",
      description:
        "When the walk starts and must end, so opening hours and clock wishes can be checked. start_time \"HH:MM\" (walker's local time, today or the next time it shows) or start_in_hours (0 = now). end_by \"HH:MM\". Per-stop windows go to set_stop_plan (arrive_after / arrive_before). clear removes the start time and end_by.",
      parameters: {
        type: "object",
        properties: {
          start_time: { type: "string" },
          start_in_hours: { type: "number" },
          end_by: { type: "string" },
          clear: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_transit",
      description:
        "Public transport for the way home: back = true means the walker rides a bus or train from where the walk ends back to the start instead of walking back (so the walk is not a loop). The server looks up a real timetable ride and says if there is none. Needs a start time (set_clock). Only the ride back is supported; for anything else say it is not supported yet. back = false removes it.",
      parameters: { type: "object", properties: { back: { type: "boolean" } }, required: ["back"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "set_start",
      description: "Set the walk's start to a candidate. For a walk IN a town, include area (town + country): the server keeps the current start if inside that town, otherwise defaults to the town candidate. Continue planning immediately; the start question is non-blocking. Omit area only for an explicitly requested start address/venue.",
      parameters: {
        type: "object",
        properties: {
          candidate_id: { type: "string" },
          area: { type: "string", description: "Named town/area of the walk, with country; checks the actual town outline, not distance from its centre" },
        },
        required: ["candidate_id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_walk_params",
      description:
        "Record limits the walker EXPLICITLY stated. Leave a field out when they said nothing: that means no limit. Never ask about unstated limits.",
      parameters: {
        type: "object",
        properties: {
          time_minutes: { type: "number" },
          add_minutes: { type: "number", description: "extra minutes on top of the walk on the map ('another hour' = 60); the server adds them to the walk's real length" },
          radius_km: { type: "number" },
          end_distance_km: { type: "number" },
          max_walk_km: { type: "number", description: "cap on the total distance walked" },
          pace_min_per_km: { type: "number", description: "minutes PER KILOMETRE (a normal walk is 12-18). 2 km/h = 30, 3 km/h = 20, 4 km/h = 15, 5 km/h = 12. For a speed in km/h use speed_kmh instead" },
          speed_kmh: { type: "number", description: "walking speed in km/h as the walker said it (1.5-8); the server converts it to min/km. Use this when they state a speed" },
          no_repeat: { type: "boolean", description: "true when the walker said never to walk the same street twice" },
          avoid_streets: { type: "array", items: { type: "string" }, description: "street names the walker does not want to walk along, exactly as they wrote them" },
          via_streets: { type: "array", items: { type: "string" }, description: "streets the walker wants the walk to go along; used by find_clean_walk" },
          stay_in_area: { type: "string", description: "town the whole walk must stay inside, with country, e.g. 'Caesarea, Israel'; the server checks the real route against its boundary" },
          access: { type: "string", enum: ["stroller", "wheelchair", "none"], description: "how the walker moves: a stroller or a wheelchair gets routes without steps and steep slopes, and a slower pace; the server checks steps, slope and surface on the real route" },
          max_grade_pct: { type: "number", description: "steepest slope the walker accepts, in percent (default 8 stroller, 6 wheelchair)" },
          clear: { type: "array", items: { type: "string", enum: ["no_repeat", "stay_in_area", "avoid_streets", "avoid_dangerous", "via_streets", "time", "max_walk", "loop", "end_distance", "access", "max_grade", "exclusions", "theme"] }, description: "rules the walker gives up: they are removed" },
          avoid_dangerous: { type: "boolean", description: "true when the walker wants to avoid dangerous roads; the server finds them from OpenStreetMap (fast roads, no sidewalk)" },
          exclude_categories: { type: "array", items: { type: "string", enum: CATEGORIES }, description: "kinds of place the walker said they do not want ('no gardens' = park): never searched for or built again; clear with clear [exclusions]" },
          exclude_places: { type: "array", items: { type: "string" }, description: "candidate ids of places the walker said no to" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ask_limits",
      description:
        "Show the walker tap-to-choose boxes for time available, search radius, how far from the start the walk may end, and the maximum walking distance. Call it once, before build_walk, when they have not given those limits. Then write one short sentence inviting them to choose.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "offer_choices",
      description:
        "Show 2-6 tap-to-choose options (short labels in the walker's language) under your next sentence. Use it when you need the walker to pick between kinds of places or alternatives, instead of asking in free text.",
      parameters: {
        type: "object",
        properties: { options: { type: "array", items: { type: "string" } } },
        required: ["options"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "accept_offer",
      description:
        "Build one of the options the app offered in its last reply (listed in the background as numbered offered options), when the walker's typed message accepts it. option is its number, starting at 1. The app builds exactly what was offered.",
      parameters: { type: "object", properties: { option: { type: "number" } }, required: ["option"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "remember",
      description:
        "Offer to save ONE lasting fact about the walker for future chats: a diet, a mobility limit, who they walk with, a strong like or dislike, a habit. Short phrase in the walker's language using their own words, e.g. 'does not eat meat', 'walks with a stroller'. The app asks the walker to confirm with a tap: never say it is saved. Only things that stay true beyond this walk; never a one-off request, a place, or a limit for this walk. When it contradicts something you already remember, set replaces to that remembered fact's exact text.",
      parameters: {
        type: "object",
        properties: { fact: { type: "string" }, replaces: { type: "string" } },
        required: ["fact"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "remember_walked_place",
      description:
        "The walker says they already walked to / visited a place (\"I was at X yesterday\"): after search_place finds it, offer to remember it so later walks do not suggest it again. The app asks the walker to confirm with a tap: never say it is saved. walked_on = YYYY-MM-DD when they said when.",
      parameters: {
        type: "object",
        properties: { candidate_id: { type: "string" }, walked_on: { type: "string" } },
        required: ["candidate_id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "estimate_walk",
      description:
        "Estimate walking distance, walking minutes, visiting minutes and total time for visiting these stops from the start (real street distances, average pace). Use it to check the stops fit the walker's limits before build_walk.",
      parameters: {
        type: "object",
        properties: { stop_ids: { type: "array", items: { type: "string" } }, ordered: {
              type: "boolean",
              description: "true when the walker stated an order for the stops (\"first the beach, then pizza\"); stop_ids must then be in exactly that order",
            }, },
        required: ["stop_ids"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_weather",
      description:
        "Check the hourly forecast at the start point for the hours the walk will take. Call it once after estimate_walk and before build_walk (and again if the walker changes the time available or says they start later). Returns `issues` (rain, thunderstorm, heat, cold, wind) with the walk hour they hit.",
      parameters: {
        type: "object",
        properties: {
          start_in_hours: { type: "number", description: "hours from now until the walk starts; 0 when they start now" },
          duration_minutes: { type: "number", description: "the walk's totalMin from estimate_walk; defaults to the time limit" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_safety",
      description:
        "Check official severe-weather warnings (thunderstorm, flood, heat, fire, wind, sea) covering the start point now or during the walk. Call it together with check_weather. Israel only; elsewhere it says no source is available.",
      parameters: {
        type: "object",
        properties: {
          start_in_hours: { type: "number", description: "hours from now until the walk starts; 0 when they start now" },
          duration_minutes: { type: "number", description: "the walk's totalMin from estimate_walk; defaults to the time limit" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_nature_hazards",
      description:
        "Wildlife and seasonal nuisances near the start point for the month of the walk (vipers, scorpions, wild boar, jackals, porcupines, ticks, sand flies, jellyfish season). Call it with check_weather for walks outdoors in nature. Report the record counts as 'N records within 5 km' and never say an area has no snakes or is safe, even when the count is 0.",
      parameters: {
        type: "object",
        properties: { start_in_hours: { type: "number", description: "hours from now until the walk starts; 0 when they start now" } },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "make_variant",
      description:
        "Make a variant of one of the walker's saved walks (use the id from recall_walks): reverse = the same walk the other way (re-routed), shorter = fewer stops to fit `minutes`, start_here = from the start point already set, skip_stop = without the stop named in stop_name. The variant is saved as a NEW walk linked to the original and its minutes/km are returned. longer / add_stop / swap_type return the saved stops so you can search and build from them. For 'same walk but ...' requests ALWAYS call recall_walks first, then this; never rebuild from scratch.",
      parameters: {
        type: "object",
        properties: {
          walk_id: { type: "string", description: "id of the saved walk, from recall_walks" },
          kind: { type: "string", enum: ["reverse", "shorter", "start_here", "skip_stop", "longer", "add_stop", "swap_type"] },
          minutes: { type: "number", description: "target total minutes (shorter)" },
          stop_name: { type: "string", description: "the stop to leave out (skip_stop)" },
          category: { type: "string", description: "kind of place to add or swap in (add_stop, swap_type)" },
        },
        required: ["walk_id", "kind"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recall_walks",
      description:
        "The walker's own saved walks, newest first, with stop names and categories. Call it first for 'like yesterday', 'like my last walks', 'other X instead'. Returns an error when none are saved: then say no saved walks were found; never invent history.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number", description: "how many walks (1-10, default 5)" },
          contains: { type: "string", description: "optional text the walk title or a stop name must contain" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_clean_walk",
      description:
        "Search the places found so far for a set of stops whose real walking loop meets the walker's rules (no street twice, inside the town, time and distance limits). Use it when the walker wants N stops with such rules, or when estimate_walk reports problems and swapping by hand is not working. Needs the start set and enough places found (call find_nearby for several kinds first, ideally 15+ places). Returns stop_ids to pass to estimate_walk and build_walk.",
      parameters: {
        type: "object",
        properties: {
          count: { type: "number", description: "how many stops in total (2-6)" },
          must_ids: { type: "array", items: { type: "string" }, description: "candidate ids that must be in the walk" },
        },
        required: ["count"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "build_walk",
      description:
        "Build and show the walk. This is the only way the map changes. Call it in the same turn once the stops fit; wait only while a safety or weather question is open. `stop_ids` are candidate ids in the order proposed.",
      parameters: {
        type: "object",
        properties: { stop_ids: { type: "array", items: { type: "string" } }, ordered: {
              type: "boolean",
              description: "true when the walker stated an order for the stops (\"first the beach, then pizza\"); stop_ids must then be in exactly that order",
            }, },
        required: ["stop_ids"],
        additionalProperties: false,
      },
    },
  },
];

export interface ToolRun {
  /** Compact JSON string handed back to the model. */
  output: string;
  state: AssistantState;
  action?: BuildAction;
  askLimits?: boolean;
  choices?: string[];
  /** Something Sol offers to remember; only the walker's tap saves it (R6-4). */
  proposedMemory?: ProposedMemory;
  /** The ways forward this call found; the server turns them into chips. Null: this call checked a route and found nothing to offer. */
  offerDraft?: OfferDraft | null;
  /** A rendered offer (only from acceptOffer, with `drift`). */
  offer?: Offer;
  drift?: { offeredKm: number; foundKm: number };
  /** A default town start to announce without pausing the planning turn. */
  defaultAreaStart?: { name: string; coordinates: Coordinates };
}

interface Estimate {
  walkKm: number;
  walkMin: number;
  visitMin: number;
  totalMin: number;
  /** On a loop, the walk back to the start: part of walkKm, not one of the legs. */
  wayBack?: { km: number; min: number };
  legs: Array<{ to: string; km: number; min: number; pace: number; arrive?: string; rest_min?: number }>;
  /** The timeline of this walk (clock times, rests). */
  t: Timeline;
  /** Stop plans that name a stop not in this walk. */
  ignored: string[];
  /** The stops in the order they are walked (not shown to the model). */
  order: Candidate[];
  /** True when the distances are straight-line estimates (the matrix service was unavailable). */
  approx: boolean;
}

/** Identifies a set of stops under the current rules, so a check made for it can be reused. */
function checkKey(ids: string[], params: WalkParams, ordered: boolean): string {
  return `${ordered ? ids.join(",") : [...ids].sort().join(",")}|${ordered}|${JSON.stringify(params)}`;
}

/** Keeps the last few checks (verdict + order + line) so build_walk does not route again, whichever of them is built. */
function rememberCheck(state: AssistantState, ids: string[], ordered: boolean, judged: Judged): NonNullable<AssistantState["checks"]> {
  const key = checkKey(ids, state.params, ordered);
  const geometry = judged.geometry?.map((p) => ({ lat: Math.round(p.lat * 1e5) / 1e5, lng: Math.round(p.lng * 1e5) / 1e5 }));
  const older = (state.checks ?? []).filter((c) => c.key !== key).map((c) => ({ key: c.key, verdict: c.verdict, orderIds: c.orderIds, ...(c.geometry ? { geometry: c.geometry } : {}) }));
  return [{ key, verdict: judged.verdict, orderIds: judged.orderIds, ...(geometry ? { geometry } : {}) }, ...older].slice(0, 3);
}

/**
 * Mid-walk a loop ends at the walk's start, not where it begins: with that start as the last row and column of the
 * matrix, every "back to point 0" distance becomes the distance to it, so orders and totals are priced to the right end.
 */
const closingAtHome = (matrix: number[][]): number[][] => {
  const home = matrix.length - 1;
  return matrix.slice(0, home).map((row, i) => row.slice(0, home).map((d, j) => (i > 0 && j === 0 ? row[home] : d)));
};

/** Shortest order from the start (closing back to it when `loop`) (or the given order when `ordered`), street distances from ORS (straight line x1.3 if ORS fails). */
async function estimateWalk(
  origin: Candidate["coordinates"],
  stops: Candidate[],
  pace: number,
  ordered = false,
  loop = false,
  plans?: WalkParams["stops"],
  extra?: { theme?: WalkParams["theme"]; order?: StopOrder; breaks?: BreakPlan; startAt?: number; timeZone?: string; access?: WalkParams["access"]; home?: Candidate["coordinates"] },
): Promise<Estimate> {
  const home = loop ? extra?.home : undefined;
  const points = [origin, ...stops.map((s) => s.coordinates), ...(home ? [home] : [])];
  let dist: number[][];
  let approx = false;
  try {
    if (matrixCoolingDown()) throw new Error("matrix cooling down");
    const m = await getMatrix({ locations: points.map(toOrsCoord), ...(extra?.access ? { profile: ACCESS_PROFILES[extra.access].mode.profile, options: ACCESS_PROFILES[extra.access].mode.options } : {}) } as Parameters<typeof getMatrix>[0]);
    dist = m.distances as number[][];
    if (!dist?.length) throw new Error("empty");
    // The router leaves pairs it cannot connect empty: a straight-line estimate, never a free 0 m leg (the real route check still decides).
    dist = dist.map((row, i) => row.map((d, j) => {
      if (typeof d === "number" && Number.isFinite(d)) return d;
      approx = true;
      return haversineDistance(points[i], points[j]) * 1.3;
    }));
  } catch (err) {
    noteMatrixError(err);
    approx = true;
    dist = points.map((a) => points.map((b) => haversineDistance(a, b) * 1.3));
  }
  if (home) dist = closingAtHome(dist);
  const ruled = !ordered && extra?.order ? bestOrderWithRules(dist, loop && !extra.order.endAt, stops.map((s) => ({ id: s.id, category: s.category })), extra.order) : null;
  const sequence = ordered ? stops.map((_, i) => i + 1) : (ruled ?? bestOrder(dist, loop));
  let at = 0;
  let wayBack: Estimate["wayBack"];
  const legs: Estimate["legs"] = [];
  const visited: Candidate[] = [];
  const legMeters: number[] = [];
  let meters = 0;
  for (const best of sequence) {
    const d = dist[at][best] ?? 0;
    meters += d;
    visited.push(stops[best - 1]);
    const legPaceNow = legPace(plans, stops[best - 1].id, pace);
    legs.push({ to: stops[best - 1].name, km: Math.round(d / 100) / 10, min: Math.round((d / 1000) * legPaceNow), pace: Math.round(legPaceNow * 10) / 10 });
    legMeters.push(d);
    at = best;
  }
  if (loop) {
    const back = dist[at][0] ?? 0;
    meters += back;
    legMeters.push(back);
    wayBack = { km: Math.round(back / 100) / 10, min: Math.round((back / 1000) * pace) };
  }
  const walkKm = Math.round(meters / 100) / 10;
  const t = timeline(visited.map((s) => ({ id: s.id, visitMin: visitMinutesAt(s, { theme: extra?.theme, order: extra?.order, endDistanceKm: loop ? 0 : undefined }) })), legMeters.map((m) => m / 1000), plans, pace, null, extra?.breaks);
  const walkMin = Math.round(t.walkMin);
  const visitMin = Math.round(t.visitMin + t.restMin);
  const sched = extra ? scheduleOf({ timeline: t, startAt: extra.startAt, timeZone: extra.timeZone }) : undefined;
  legs.forEach((l, i) => {
    if (sched?.[i]) l.arrive = sched[i].arrive;
    if (t.legs[i]?.restMin) l.rest_min = t.legs[i].restMin;
  });
  return {
    ...(wayBack ? { wayBack } : {}), walkKm, walkMin, visitMin, totalMin: walkMin + visitMin, legs, t, order: visited, approx, ignored: t.ignored };
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function addCandidates(state: AssistantState, found: Candidate[]): Candidate[] {
  const known = new Map(state.candidates.map((c) => [c.placeId, c]));
  const result: Candidate[] = [];
  // From the highest id in use: after old places are dropped, a count would hand out an id twice.
  let next = state.candidates.reduce((max, c) => Math.max(max, Number(/^c(\d+)$/.exec(c.id)?.[1] ?? 0)), 0);
  for (const c of found) {
    const existing = known.get(c.placeId);
    if (existing) {
      if (!c.placeId.startsWith("via:")) existing.fetchedAt = Date.now();
      if (!existing.hours && c.hours) existing.hours = c.hours;
      if (existing.wheelchairEntrance === undefined && c.wheelchairEntrance !== undefined) existing.wheelchairEntrance = c.wheelchairEntrance;
      if (existing.rating === undefined && c.rating !== undefined) {
        existing.rating = c.rating;
        existing.ratingCount = c.ratingCount;
      }
      if (c.themeKind) existing.themeKind = c.themeKind;
      if (c.lodging) existing.lodging = true;
      if (c.addressLike) existing.addressLike = true;
      if (c.googleType) existing.googleType = c.googleType;
      if (c.asked) existing.asked = true;
      if (c.focus) existing.focus = [...new Set([...(existing.focus ?? []), ...c.focus])];
      if (c.area) existing.area = c.area;
      result.push(existing);
      continue;
    }
    const withId = { ...c, name: cleanUntrustedText(c.name, 120), id: `c${++next}`, ...(c.placeId.startsWith("via:") ? {} : { fetchedAt: Date.now() }) };
    state.candidates.push(withId);
    known.set(c.placeId, withId);
    result.push(withId);
  }
  return result;
}

/** What the model sees: id, name, kind, distance. Coordinates stay on the server. */
function compact(list: Candidate[]): string {
  return JSON.stringify(
    list.slice(0, MAX_RESULTS_TO_MODEL).map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.category,
      ...(c.themeKind ? { theme_kind: c.themeKind } : {}),
      ...(c.distanceMeters !== undefined ? { dist_m: c.distanceMeters } : {}),
      ...(c.rating !== undefined ? { google_rating: Math.round(c.rating * 10) / 10, google_reviews: c.ratingCount } : {}),
      ...(c.openNow === false ? { closed_now: true } : {}),
    })),
  );
}

const themeTag = (p: GooglePlace): { themeKind?: ThemeKind; focus?: FocusType[] } => {
  const kind = themeKindOf(p);
  const types = focusOfPlace(p);
  return { ...(kind ? { themeKind: kind } : {}), ...(types.length ? { focus: types } : {}) };
};

const SPENT = "place search limit reached for today: tell the walker";

/** One typed search, retried once with only the long-standing types if Google rejects a newer type name. */
async function typedSearch(kinds: ThemeKind[], center: Coordinates, radius: number, byDistance: boolean, gate?: PlacesGate): Promise<GooglePlace[] | null> {
  if (gate && !(await gate.take())) return null;
  try {
    return await searchNearbyTypes({ include: kinds.flatMap((k) => THEME_TYPES[k]), excludePrimary: NEVER_THEME_PRIMARY }, center, radius, byDistance);
  } catch (err) {
    if (!(err instanceof Error && err.message.includes("(400)"))) throw err;
    if (gate && !(await gate.take())) return null;
    return searchNearbyTypes({ include: kinds.flatMap((k) => CORE_TYPES[k]), excludePrimary: CORE_NEVER }, center, radius, byDistance);
  }
}

/**
 * The theme's own search (1 call; a 2nd and 3rd only to look further for a market). Every usable place becomes a
 * candidate; what could not be found is kept for the server's sentence.
 */
async function findThemePlaces(state: AssistantState, radiusArg: number | undefined, gate?: PlacesGate, lookFurther = true): Promise<ToolRun> {
  const theme = state.params.theme;
  if (!theme) return { output: JSON.stringify({ error: "no theme in the walker's words: use find_nearby" }), state };
  const origin = state.origin;
  if (!origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
  const radius = Math.min(MAX_NEARBY_RADIUS_M, radiusArg ?? (state.params.radiusKm ? state.params.radiusKm * 1000 : DEFAULT_NEARBY_RADIUS_M));
  const town = await townOf(state.params.stayInArea);
  const dist = (p: GooglePlace) => haversineDistance(origin, p.coordinates);
  const allowed = (p: GooglePlace) =>
    !state.avoid?.placeIds.includes(p.placeId) && !state.avoid?.spots.some((s) => haversineDistance(s, p.coordinates) <= 40) && !state.exclude?.placeIds.includes(p.placeId) && placedIn(p, town) === true;
  // With no start time the walk starts now, so a place closed now is not a stop.
  const open = (p: GooglePlace) => state.params.startAt !== undefined || p.openNow !== false;
  const found = new Map<string, { place: GooglePlace; kind: ThemeKind }>();
  const keep = (list: GooglePlace[], fromMarketSearch = false) => {
    for (const p of list) {
      const kind = themeKindOf(p, fromMarketSearch);
      if (kind && theme.kinds.includes(kind) && allowed(p) && open(p) && dist(p) <= radius) found.set(p.placeId, { place: p, kind });
    }
  };
  const first = await typedSearch(theme.kinds, origin, radius, false, gate);
  if (!first) return { output: JSON.stringify({ error: SPENT }), state };
  keep(first);
  const wantsMarket = theme.kinds.includes("market");
  const hasMarket = () => [...found.values()].some((f) => f.kind === "market");
  let nearest: GooglePlace | undefined;
  const further = (list: GooglePlace[], fromMarketSearch = false) =>
    list.filter((p) => themeKindOf(p, fromMarketSearch) === "market" && allowed(p) && open(p) && dist(p) > radius).sort((a, b) => dist(a) - dist(b))[0];
  if (wantsMarket && lookFurther && !hasMarket()) {
    const wider = await typedSearch(["market"], origin, MAX_NEARBY_RADIUS_M, true, gate);
    if (wider) {
      keep(wider);
      nearest = further(wider);
      // Google may not type a shuk as a market at all: one search by name, kept only when the name says so.
      if (!hasMarket() && !nearest && (!gate || (await gate.take()))) {
        const named = await searchTextPlaces("שוק", origin, 10, false, MAX_NEARBY_RADIUS_M);
        keep(named, true);
        nearest = further(named, true);
      }
    }
  }
  // "Good food": a rating floor, relaxed when it would leave too little to choose from.
  const all = [...found.values()];
  const food = all.filter((f) => f.kind !== "market");
  const good = food.filter((f) => (f.place.rating ?? 0) >= MIN_RATING && (f.place.ratingCount ?? 0) >= MIN_RATING_COUNT);
  const relaxed = good.length < 3 && food.length > good.length;
  const usable = [...all.filter((f) => f.kind === "market"), ...(relaxed ? food : good)];
  const best = [...usable].sort((a, b) => Number(b.kind === "market") - Number(a.kind === "market") || placeScore(b.place) - placeScore(a.place) || dist(a.place) - dist(b.place)).slice(0, MAX_THEME_ADDED);
  const added = addCandidates(
    state,
    best.map(({ place: p, kind }) => ({
      id: "",
      name: p.name,
      coordinates: p.coordinates,
      category: kind === "market" ? ("shopping" as const) : ("food" as const),
      themeKind: kind,
      placeId: p.placeId,
      ...(p.area ? { area: p.area } : {}),
      distanceMeters: Math.round(dist(p)),
      ...(p.rating !== undefined ? { rating: p.rating, ratingCount: p.ratingCount } : {}),
      ...(p.openNow === false ? { openNow: false } : {}),
      ...(p.hours ? { hours: p.hours } : {}),
      ...(p.wheelchairEntrance !== undefined ? { wheelchairEntrance: p.wheelchairEntrance } : {}),
    })),
  );
  const noMarket = wantsMarket && !added.some((c) => c.themeKind === "market");
  const noFood = theme.kinds.some((k) => k !== "market") && !added.some((c) => c.themeKind !== "market");
  if (noMarket || noFood) {
    state.themeGap = { radiusKm: radius / 1000, noMarket, noFood, ...(noMarket && nearest ? { nearestMarket: { name: cleanUntrustedText(nearest.name, 60), km: dist(nearest) / 1000 } } : {}) };
  } else delete state.themeGap;
  // Markets first, then the better places: the model sees only a few.
  const shown = [...added].sort((a, b) => Number(b.themeKind === "market") - Number(a.themeKind === "market") || placeScore(b) - placeScore(a) || (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
  const counts = Object.fromEntries(theme.kinds.map((k) => [k, added.filter((c) => c.themeKind === k).length]));
  const notes = [
    noMarket || noFood ? "The app itself tells the walker what is missing: do not repeat it, and do not fill the gap with another kind of place." : "",
    relaxed ? "Few places pass the rating floor, so lower-rated or unrated ones are included: say so in a few words." : "",
  ].filter(Boolean);
  return {
    output: added.length ? `${compact(shown)}\nfound: ${JSON.stringify(counts)}${notes.length ? `\n${notes.join(" ")}` : ""}` : JSON.stringify({ error: "nothing matching the theme is in range and open: tell the walker, do not offer another kind unasked", found: counts }),
    state,
  };
}

/** Google searches one request may spend on the chosen types, whatever is picked. */
const FOCUS_CALLS_PER_TURN = 3;
/** "Must-see" means many people thought so. */
const MUST_SEE_REVIEWS = 200;

/** The chosen types that have no usable place yet. */
function unsearchedTypes(state: AssistantState): FocusType[] {
  const focus = activeFocus(state.params);
  if (!focus) return [];
  return focus.types.filter((t) => !state.candidates.some((c) => matchedTypes(c, state.params).includes(t)));
}

const MAX_LITTLE_KNOWN = 6;

const wikidataCategory = (kind: string): AttractionCategory => {
  if (kind === "Viewpoint") return "viewpoint";
  if (kind === "Museum") return "museum";
  if (kind === "Park" || kind === "Garden") return "park";
  return ["Nature reserve", "National park", "Waterfall", "Spring", "Cave", "Wadi", "Stream", "River", "Mountain", "Hill", "Beach"].includes(kind) ? "nature" : "landmark";
};

/** Little-known Wikidata places in range, nearest first. A slow or failing Wikidata means none, never a failed turn. */
async function littleKnownNear(origin: Coordinates, radius: number, town: TownFilter, state: AssistantState): Promise<NotablePlace[]> {
  const dLat = radius / 111_000;
  const dLng = dLat / Math.max(0.2, Math.cos((origin.lat * Math.PI) / 180));
  try {
    const places = await fetchLittleKnown({ south: origin.lat - dLat, west: origin.lng - dLng, north: origin.lat + dLat, east: origin.lng + dLng });
    const away = (p: NotablePlace) => haversineDistance(origin, { lat: p.lat, lng: p.lng });
    return places
      .filter((p) => away(p) <= radius && placedIn({ coordinates: { lat: p.lat, lng: p.lng } }, town) === true && !state.avoid?.spots.some((s) => haversineDistance(s, { lat: p.lat, lng: p.lng }) <= 40) && !state.exclude?.placeIds.includes(`wd:${p.id}`))
      .sort((a, b) => away(a) - away(b));
  } catch (error) {
    console.warn("Wikidata little-known search failed.", error);
    return [];
  }
}

/**
 * Finds places of the chosen types around the start: food by the themed search, must-see by one search, nature and
 * viewpoints by one shared search (plus a name search for viewpoints, which Google rarely types), gems by our own test.
 */
async function findFocusPlaces(state: AssistantState, radiusArg: number | undefined, gate?: PlacesGate): Promise<ToolRun> {
  const focus = activeFocus(state.params);
  if (!focus) return { output: JSON.stringify({ error: "no attraction types chosen: use find_nearby" }), state };
  let used = 0;
  const capped: PlacesGate = {
    take: async (n = 1) => {
      if (used + n > FOCUS_CALLS_PER_TURN || (gate && !(await gate.take(n)))) return false;
      used += n;
      return true;
    },
  };
  const food = focus.types.includes("food_markets");
  if (food && !state.params.theme) state.params.theme = { kinds: [...THEME_KINDS], only: focus.strict };
  if (focus.types.length === 1 && food) return findThemePlaces(state, radiusArg, capped);
  const origin = state.origin;
  if (!origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
  const wanted = unsearchedTypes(state);
  const outputs: string[] = [];
  if (wanted.includes("food_markets")) outputs.push((await findThemePlaces(state, radiusArg, capped, false)).output);

  const radius = Math.min(MAX_NEARBY_RADIUS_M, radiusArg ?? (state.params.radiusKm ? state.params.radiusKm * 1000 : DEFAULT_NEARBY_RADIUS_M));
  const town = await townOf(state.params.stayInArea);
  const allowed = (p: GooglePlace) =>
    !state.avoid?.placeIds.includes(p.placeId) && !state.avoid?.spots.some((s) => haversineDistance(s, p.coordinates) <= 40) && !state.exclude?.placeIds.includes(p.placeId) &&
    placedIn(p, town) === true && haversineDistance(origin, p.coordinates) <= radius && (state.params.startAt !== undefined || p.openNow !== false);
  const found = new Map<string, { place: GooglePlace; types: FocusType[] }>();
  const keep = (list: GooglePlace[], types: FocusType[], fromViewSearch = false) => {
    for (const p of list) {
      const tags = focusOfPlace(p, fromViewSearch).filter((t) => types.includes(t));
      if (allowed(p) && (tags.length || (types.includes("hidden_gems") && isGem(p)))) {
        found.set(p.placeId, { place: p, types: [...new Set([...(found.get(p.placeId)?.types ?? []), ...focusOfPlace(p, fromViewSearch)])] });
      }
    }
  };
  const search = async (include: string[], excludePrimary: string[], core: string[]): Promise<GooglePlace[]> => {
    if (!(await capped.take())) return [];
    try {
      return await searchNearbyTypes({ include, excludePrimary }, origin, radius, false);
    } catch (err) {
      if (!(err instanceof Error && err.message.includes("(400)")) || !(await capped.take())) throw err;
      return searchNearbyTypes({ include: core, excludePrimary: [] }, origin, radius, false);
    }
  };

  if (wanted.includes("must_see")) {
    const spec = FOCUS_SEARCH.must_see;
    const list = (await search(spec.include, spec.excludePrimary, spec.core)).filter((p) => focusOfPlace(p).includes("must_see"));
    const popular = list.filter((p) => (p.ratingCount ?? 0) >= MUST_SEE_REVIEWS);
    const top = popular.length >= 3 ? popular : [...list].sort((a, b) => (b.ratingCount ?? 0) - (a.ratingCount ?? 0)).slice(0, Math.ceil(list.length / 2));
    keep(top, ["must_see"]);
  }
  const outdoor = (["viewpoints", "nature_parks"] as const).filter((t) => wanted.includes(t));
  if (outdoor.length) {
    const specs = outdoor.map((t) => FOCUS_SEARCH[t]);
    keep(await search(specs.flatMap((x) => x.include), [...new Set(specs.flatMap((x) => x.excludePrimary))], specs.flatMap((x) => x.core)), [...outdoor]);
    if (wanted.includes("viewpoints") && ![...found.values()].some((f) => f.types.includes("viewpoints")) && (await capped.take())) {
      keep(await searchTextPlaces("תצפית", origin, 10, true, radius), ["viewpoints"], true);
    }
  }
  // Gems come first from Wikidata (free). Google is asked only when gems are all that was picked and Wikidata has few.
  const little = wanted.includes("hidden_gems") ? await littleKnownNear(origin, radius, town, state) : [];
  if (wanted.includes("hidden_gems") && focus.types.length === 1 && little.length < 3) {
    const include = [...FOCUS_SEARCH.must_see.include, ...FOCUS_SEARCH.nature_parks.include, ...FOCUS_SEARCH.viewpoints.include];
    keep(await search(include, FOCUS_SEARCH.nature_parks.excludePrimary, FOCUS_SEARCH.must_see.core), ["hidden_gems"]);
  }

  // The same place from both sources is kept once, and Google's wins (matched by name, never by position).
  const named = new Set([...[...found.values()].map((f) => areaKey(f.place.name)), ...state.candidates.map((c) => areaKey(c.name))]);
  const gems = addCandidates(
    state,
    little
      .filter((p) => !named.has(areaKey(p.name)))
      .slice(0, MAX_LITTLE_KNOWN)
      .map((p) => ({
        id: "",
        name: p.name,
        coordinates: { lat: p.lat, lng: p.lng },
        category: wikidataCategory(p.kind),
        focus: ["hidden_gems" as const],
        placeId: `wd:${p.id}`,
        distanceMeters: Math.round(haversineDistance(origin, { lat: p.lat, lng: p.lng })),
      })),
  );
  const added = addCandidates(
    state,
    [...found.values()]
      .sort((a, b) => placeScore(b.place) - placeScore(a.place))
      .slice(0, MAX_THEME_ADDED)
      .map(({ place: p, types }) => ({
        id: "",
        name: p.name,
        coordinates: p.coordinates,
        category: focusCategory(p, types),
        ...(types.length ? { focus: types } : {}),
        placeId: p.placeId,
        ...(p.area ? { area: p.area } : {}),
        distanceMeters: Math.round(haversineDistance(origin, p.coordinates)),
        ...(p.rating !== undefined ? { rating: p.rating, ratingCount: p.ratingCount } : {}),
        ...(p.openNow === false ? { openNow: false } : {}),
        ...(p.hours ? { hours: p.hours } : {}),
        ...(p.wheelchairEntrance !== undefined ? { wheelchairEntrance: p.wheelchairEntrance } : {}),
      })),
  );
  // Each type gets its turn in what the model sees, so one common kind does not hide a rare one.
  const matching = state.candidates.filter((c) => matchedTypes(c, state.params).length);
  const shown = [...new Set(focus.types.flatMap((t) => matching.filter((c) => matchedTypes(c, state.params).includes(t)).slice(0, 3)).concat(added, gems))];
  const counts = Object.fromEntries(focus.types.map((t) => [t, matching.filter((c) => matchedTypes(c, state.params).includes(t)).length]));
  const missing = focus.types.filter((t) => !counts[t]);
  if (missing.length) state.focusShort = { found: 0, others: 0, missing };
  return {
    output: shown.length
      ? `${compact(shown)}
found: ${JSON.stringify(counts)}${missing.length ? "\nThe app itself tells the walker which type is missing: do not repeat it." : ""}`
      : [...outputs, JSON.stringify({ error: "nothing of the chosen types is in range and open: tell the walker", found: counts })].join("\n"),
    state,
  };
}

/** Runs one tool call against the state. Never throws: a failure is an answer the model can read. */
/** Longer than this is almost certainly a wrong start or place, not a walk. */
const MAX_PLAUSIBLE_WALK_KM = 30;

/** "today" / "tomorrow" / the ISO date, relative to the first forecast day. */
function dayLabel(todayIso: string, dateIso: string): string {
  const diff = Math.round((Date.parse(`${dateIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000);
  return diff === 0 ? "today" : diff === 1 ? "tomorrow" : dateIso;
}

/** Makes and saves one variant of the walker's walk; the answer is what the model is told (no coordinates). */
export type MakeVariantFn = (walkId: string, request: VariantRequest) => Promise<Record<string, unknown>>;

/** The ways forward from a refused route that one tap can build: each meets every rule once its own setting applies. */
/** A place the walker said no to. A stop already on their walk stays (it is theirs to drop), unless they said no this turn. */
const saidNo = (c: Candidate, state: AssistantState): boolean =>
  (state.excludeSetThisTurn || !(state.current?.ids ?? []).includes(c.id)) && Boolean(state.exclude?.categories.includes(c.category as AttractionCategory) || state.exclude?.placeIds.includes(c.placeId));

const offFocus = (c: Candidate, state: AssistantState): boolean =>
  Boolean(activeFocus(state.params)) && c.category !== "area" && !(state.current?.ids ?? []).includes(c.id) && matchedTypes(c, state.params).length === 0;

/** Places that may stand in for a stop in an offered alternative. */
const sparesFor = (list: Candidate[], state: AssistantState): Candidate[] => list.filter((c) => !saidNo(c, state) && !(activeFocus(state.params)?.strict && offFocus(c, state)));

/** The town the walker asked to stay in: its outline for map data, its names for Google places. */
async function townOf(name: string | undefined): Promise<TownFilter> {
  if (!name) return { boundary: null, area: null };
  const boundary = await fetchTownBoundary(name);
  return { boundary, area: await fetchTownArea(name) };
}
interface TownFilter {
  boundary: Awaited<ReturnType<typeof fetchTownBoundary>>;
  area: TownArea | null;
}

/**
 * A Google place (it carries its address) is judged by the town in that address, never by its coordinates against an
 * outline; anything else by the outline. "unknown": Google named no town, so the place is left out and counted.
 */
function placedIn(c: { coordinates: Coordinates; area?: PlaceArea }, town: TownFilter): boolean | "unknown" {
  if (c.area) return town.area ? inArea(c.area, town.area, c.coordinates) : true;
  return !town.boundary || insideBoundary(c.coordinates, town.boundary);
}

/** The Google place a point was taken from, when it was (set_start copies a candidate's coordinates). */
const googlePlaceAt = (state: AssistantState, point: Coordinates): Candidate | undefined => state.candidates.find((c) => c.area && haversineDistance(c.coordinates, point) < 1);

/** A chosen type with no place found yet: the server searches itself, whatever the model did. */
const needsFocusSearch = (state: AssistantState): boolean => Boolean(state.origin && unsearchedTypes(state).length);

/** Not one place of any chosen type: only then does a walk stop at the search's answer. */
const nothingChosen = (state: AssistantState): boolean => {
  const focus = activeFocus(state.params);
  return Boolean(focus?.strict) && !state.candidates.some((c) => matchedTypes(c, state.params).length);
};

/** What the walk is about, for a refusal the model reads. */
const focusLabel = (state: AssistantState): string => {
  const types = activeFocus(state.params)?.types ?? [];
  return types.length === 1 && types[0] === "food_markets" && state.params.theme ? state.params.theme.kinds.join(", ") : types.join(", ");
};

/** Why these stops can never be built (exclusions, theme, two meals), or null. Offers and estimates use the same answer. */
function buildRefusal(picked: Candidate[], state: AssistantState): string | null {
  const refused = picked.filter((c) => saidNo(c, state));
  if (refused.length) return `the walker said no to ${refused.map((c) => `${c.id} (${c.category})`).join(", ")}: leave it out or ask them`;
  const focus = activeFocus(state.params);
  if (!focus) return null;
  const onWalk = new Set(state.current?.ids ?? []);
  const mine = picked.filter((c) => c.category !== "area" && !onWalk.has(c.id));
  const off = mine.filter((c) => offFocus(c, state));
  if (focus.strict && off.length) {
    return `this is a themed walk (${focusLabel(state)}) and ${off.map((c) => `${c.id} "${c.name}"`).join(", ")} is not part of it: leave it out and build fewer stops. Clear the theme only if the walker asked for something else.`;
  }
  // Preferred: at least two of every three stops, as long as that many places of the chosen types exist. A set the app
  // itself picked, or another kind the walker named in this message, passes.
  const ids = picked.map((c) => c.id).sort().join();
  const checked = state.appSets?.includes(ids);
  if (!focus.strict && !state.otherAsked && !checked) {
    const usable = state.candidates.filter((c) => !saidNo(c, state) && matchedTypes(c, state.params).length).length;
    const need = Math.min(minFocus(mine.length), usable);
    if (mine.length - off.length < need) {
      return `the walker prefers ${focusLabel(state)}: at least ${need} of these ${mine.length} stops must be of those kinds. Use find_clean_walk, or say why not.`;
    }
  }
  return focus.types.includes("food_markets") && tooManyMeals(mine) ? "two sit-down meals in one walk: keep one and use tastings for the rest" : null;
}

/** Rules that, with only missing map data behind them, are the app's to report once the walk is built. */
const SURFACE_RULES = new Set(["surface", "accessible_stops", "no_steps", "max_grade"]);

/** The verdict as the model reads it before a build: data gaps are left out, and an assumed start is named once. */
function forModel(verdict: Verdict) {
  const { startAssumedAt, rules, ...rest } = verdict;
  return {
    ...rest,
    ...(startAssumedAt !== undefined ? { start_assumed: "now" } : {}),
    rules: rules
      .filter((r) => !r.soft && !(r.rule === "open_hours" && r.status === "not_checked") && !(SURFACE_RULES.has(r.rule) && r.dataGap && r.status !== "met" && r.status !== "not_met"))
      .map(({ stops: _stops, ...r }) => r),
  };
}

const pickedFrom = (ids: string[], state: AssistantState): Candidate[] => ids.map((id) => state.candidates.find((c) => c.id === id)).filter((c): c is Candidate => Boolean(c));

function routeOffer(judged: Judged, state: AssistantState): OfferDraft | undefined {
  const options: DraftOption[] = [];
  for (const a of judged.alternatives ?? []) {
    if (a.rulesBroken.length || !a.what || !a.verdict || buildRefusal(pickedFrom(a.stop_ids, state), state)) continue;
    const base = { what: a.what, stopIds: a.stop_ids, walkKm: a.walkKm, totalMin: a.totalMin, geometry: a.geometry };
    if (a.what.kind !== "giveUp") {
      options.push({ ...base, verdict: a.verdict });
      continue;
    }
    const rule = a.what.rule;
    const drop = DROP_FOR_RULE[rule];
    if (rule === "surface" && a.what.amount !== undefined) options.push({ ...base, verdict: giveUp(a.verdict, rule), set: { acceptRoughKm: Math.min(5, a.what.amount) } });
    else if (drop) options.push({ ...base, verdict: giveUp(a.verdict, rule), set: { drop: [drop] } });
  }
  const broken = judged.verdict.rules.filter((r) => r.status === "not_met").map((r) => ({ rule: r.rule, value: r.value }));
  return broken.length ? { kind: "route", broken, options } : undefined;
}

/** The walker's local day, for "already answered today". */
function localDay(params: WalkParams, atMs: number): string {
  const zone = zoneOf(params);
  return new Date(atMs + (zone ? (tzOffsetMin(zone, atMs) ?? 0) : 0) * 60000).toISOString().slice(0, 10);
}

/** A themed walk's checked stops would be closed with this start. */
function closedAt(state: AssistantState, check: NonNullable<AssistantState["checks"]>[number], startAt: number): boolean {
  if (!state.origin || !check.geometry) return false;
  return closedOnArrival(judgeClock(state.origin, pickedFrom(check.orderIds, state), check.geometry, { ...state.params, startAt }, state.loopHome).rules);
}

/** "Start now anyway" within this long of the check that assumed "now" is the same clock: the stored line stands. */
const SAME_NOW_MS = 20 * 60000;

/** The place's own UTC offset (from Google) beats the browser zone: a tourist plans Paris from a phone set to Israel. */
function applyPlaceOffset(state: AssistantState): void {
  if (!state.origin) return;
  const near = state.candidates
    .filter((c) => c.hours?.utcOffsetMin !== undefined)
    .sort((a, b) => haversineDistance(state.origin!, a.coordinates) - haversineDistance(state.origin!, b.coordinates))[0];
  if (near && haversineDistance(state.origin, near.coordinates) < 30000) state.params.placeOffsetMin = near.hours!.utcOffsetMin;
  else delete state.params.placeOffsetMin; // the origin moved away from the city the old offset came from
}

/** The stored verdict under a new start time, judged on the stored line; undefined when only a new route can tell. */
function rejudged(verdict: Verdict, stopIds: string[], geometry: Coordinates[], state: AssistantState): Verdict | undefined {
  const stops = pickedFrom(stopIds, state);
  // The ride home needs a new lookup.
  if (!state.origin || stops.length !== stopIds.length || verdict.rules.some((r) => r.rule === "transit")) return undefined;
  const clock = judgeClock(state.origin, stops, geometry, state.params, state.loopHome);
  if (clock.rules.some((r) => CLOCK_RULES.has(r.rule) && r.status === "not_met")) return undefined;
  const fresh = new Set(clock.rules.map((r) => r.rule));
  const rules = [...verdict.rules.filter((r) => !fresh.has(r.rule) && !CLOCK_RULES.has(r.rule)), ...clock.rules];
  const { startAssumedAt: _assumed, schedule: _old, ...rest } = verdict;
  return { ...rest, rules, broken: rules.some((r) => r.status === "not_met"), ok: rules.every((r) => r.status === "met"), ...(clock.schedule ? { schedule: clock.schedule } : {}) };
}

/** "Start later?" as two chips, for the stops of the newest route check. */
function weatherOffer(state: AssistantState, better: { at: string; date: string }, startKnown: boolean): OfferDraft | undefined {
  const check = state.checks?.[0];
  const zone = zoneOf(state.params);
  const startAt = zone ? localTimeOnDay(better.at, zone, Date.parse(`${better.date}T12:00:00Z`)) : null;
  if (!check || check.verdict.broken || check.verdict.unavailable || startAt === null) return undefined;
  if (buildRefusal(pickedFrom(check.orderIds, state), state)) return undefined;
  const base = { stopIds: check.orderIds, walkKm: check.verdict.walkKm, totalMin: check.verdict.totalMin, verdict: check.verdict, geometry: check.geometry };
  // Each chip is judged under the clock its own tap sets: a chip that would be refused on tap is not shown.
  const keepAt = state.params.startAt ?? Date.now();
  const all: DraftOption[] = [
    { ...base, what: { kind: "startAt", at: better.at, tomorrow: better.date !== localDay(state.params, Date.now()) }, set: { startAt, weatherAnswered: true } },
    { ...base, what: { kind: startKnown ? "keepStart" : "startNow" }, set: { ...(startKnown ? {} : { startNow: true }), weatherAnswered: true } },
  ];
  const options = all.filter((o) => !closedAt(state, check, o.set?.startAt ?? (o.set?.startNow ? Date.now() : keepAt)));
  return options.length ? { kind: "weather", broken: [], options } : undefined;
}

/**
 * Builds option `index` of the offer the walker is answering: its settings are applied, and the stored checked line is
 * reused, so what is built is what the chip said. With no usable line it is routed again, and a route that comes out
 * different is offered back instead of built (`drift`).
 */
export async function acceptOffer(index: number, input: AssistantState, budget: RoutingBudget): Promise<ToolRun> {
  const offer = input.lastOffer;
  const option = offer?.options[index];
  if (!offer || !option) return { output: JSON.stringify({ error: "there is no such offered option" }), state: input };
  const set = option.set ?? {};
  const params = { ...input.params };
  let noRepeatFromLoop = input.noRepeatFromLoop;
  for (const key of set.drop ?? []) {
    delete params[key];
    if (key === "noRepeat") noRepeatFromLoop = undefined;
  }
  if (set.acceptRoughKm !== undefined) params.acceptRoughKm = set.acceptRoughKm;
  if (set.startAt !== undefined) params.startAt = Math.max(set.startAt, Date.now());
  if (set.startNow) params.startAt = Date.now();
  const state: AssistantState = {
    ...input,
    params,
    noRepeatFromLoop,
    // Accepting a checked route is an answer to the limits too: the chip showed what will be built.
    limitsSettled: true,
    // The tapped stops are the walk now (rough ground accepted for them stays accepted).
    chosen: option.stopIds,
    ...(set.weatherAnswered ? { weatherAnswer: localDay(params, Date.now()) } : {}),
  };
  const setsClock = set.startAt !== undefined || set.startNow === true;
  applyPlaceOffset(state);
  let stored = option.verdict;
  if (stored && needsFreshCheck(option, setsClock)) {
    const sameNow = set.startNow === true && stored.startAssumedAt !== undefined && Date.now() - stored.startAssumedAt < SAME_NOW_MS;
    if (!sameNow) stored = option.geometry ? rejudged(stored, option.stopIds, option.geometry, state) : undefined;
  }
  const reuse = Boolean(stored && option.geometry && state.origin && !movedFrom(offer, state.origin));
  state.checks = reuse ? [{ key: checkKey(option.stopIds, params, true), verdict: stored!, orderIds: option.stopIds, geometry: option.geometry }] : [];
  const run = await runTool("build_walk", JSON.stringify({ stop_ids: option.stopIds, ordered: true }), state, budget);
  if (!run.action) return { ...run, state: { ...run.state, chosen: input.chosen } };
  if (reuse) return run;
  const built = (JSON.parse(run.output) as { verdict?: Verdict }).verdict;
  if (!built || built.unavailable || !drifted(option.walkKm, built.walkKm)) return run;
  const foundKm = Math.round(built.walkKm * 10) / 10;
  const again = renderOffer(
    { kind: "route", broken: [], options: [{ what: { kind: "giveUp", rule: "max_walk" }, stopIds: option.stopIds, walkKm: built.walkKm, totalMin: built.totalMin, verdict: built, geometry: run.action.geometry }] },
    run.action.origin,
    isHebrew(option.label),
  );
  return { output: JSON.stringify({ error: "the route changed since it was offered", offered_km: option.walkKm, found_km: foundKm }), state: { ...run.state, chosen: input.chosen }, offer: again, drift: { offeredKm: Math.round(option.walkKm * 10) / 10, foundKm } };
}

export async function runTool(
  name: string,
  rawArgs: string,
  input: AssistantState,
  /** Directions calls shared by every tool of one assistant turn (ORS allows ~40 a minute). */
  budget: RoutingBudget = makeBudget(TURN_ROUTING_CALLS),
  /** Loads the signed-in walker's saved walks; absent for guests. */
  loadWalks?: LoadWalks,
  /** The walker's Google Places budget; a search is refused once it is spent. */
  placesGate?: PlacesGate,
  /** Makes and saves a deterministic variant of one of the walker's walks; absent for guests. */
  makeVariantFn?: MakeVariantFn,
): Promise<ToolRun> {
  let notChecked: RuleResult[] = [];
  let builtVerdict: Verdict | undefined;
  let builtGeometry: Coordinates[] | undefined;
  const state: AssistantState = {
    ...input,
    params: { ...input.params },
    candidates: [...input.candidates],
    chosen: [...input.chosen],
  };
  applyPlaceOffset(state);
  const parsedArgs = parseToolArgs(ASSISTANT_TOOL_ARGS, name, rawArgs);
  if (!parsedArgs.ok) return { output: JSON.stringify({ error: parsedArgs.error }), state };
  const args = parsedArgs.args;

  try {
    if (name === "search_place") {
      const query = typeof args.query === "string" ? args.query.trim().slice(0, 120) : "";
      if (!query) return { output: JSON.stringify({ error: "query required" }), state };
      if (placesGate && !(await placesGate.take())) return { output: JSON.stringify({ error: "place search limit reached for today: tell the walker" }), state };
      const places = await searchTextPlaces(query, state.origin ?? undefined, 3, true);
      const found = addCandidates(
        state,
        places.map((p) => ({
          id: "",
          name: p.name,
          coordinates: p.coordinates,
          category: categoryOfGoogleTypes(p.primaryType, p.types),
          ...(isLodgingTypes(p.primaryType, p.types) ? { lodging: true } : {}),
          ...(isAddressLike(p.primaryType, p.types) ? { addressLike: true } : {}),
          ...(p.primaryType ? { googleType: p.primaryType } : {}),
          asked: true,
          ...themeTag(p),
          placeId: p.placeId,
          ...(p.area ? { area: p.area } : {}),
          ...(p.hours ? { hours: p.hours } : {}),
          ...(p.wheelchairEntrance !== undefined ? { wheelchairEntrance: p.wheelchairEntrance } : {}),
          distanceMeters: state.origin
            ? Math.round(haversineDistance(state.origin, p.coordinates))
            : undefined,
        })),
      );
      return { output: found.length ? compact(found) : JSON.stringify({ error: "nothing found" }), state };
    }

    if (name === "set_theme") {
      if (state.loopHome) return { output: JSON.stringify({ error: "the walk is already under way: a theme is set while planning" }), state };
      const theme = cleanTheme({ kinds: args.kinds, only: args.only });
      if (!theme) return { output: JSON.stringify({ error: "unknown kinds" }), state };
      state.params.theme = theme;
      delete state.params.focus; // the words are about food now
      delete state.themeGap;
      return { output: JSON.stringify({ ok: true, theme, next: "call find_theme_places, then find_clean_walk" }), state };
    }

    if (name === "set_focus") {
      if (state.loopHome) return { output: JSON.stringify({ error: "the walk is already under way: attraction types are set while planning" }), state };
      const types = cleanFocusTypes(args.types);
      if (!types.length) return { output: JSON.stringify({ error: "unknown types" }), state };
      const strict = args.only === true;
      state.params.focus = { types, strict, from: "words" };
      if (types.includes("food_markets")) state.params.theme = { kinds: state.params.theme?.kinds ?? [...THEME_KINDS], only: strict };
      else delete state.params.theme;
      delete state.themeGap;
      return { output: JSON.stringify({ ok: true, types, only: strict, next: "call find_theme_places, then find_clean_walk" }), state };
    }

    if (name === "find_theme_places") return await findFocusPlaces(state, num(args.radius_m), placesGate);

    if (name === "find_nearby") {
      const category = CATEGORIES.find((c) => c === args.category);
      if (!category) return { output: JSON.stringify({ error: "unknown category" }), state };
      if (state.exclude?.categories.includes(category)) {
        return { output: JSON.stringify({ error: `the walker said no to ${category} places: do not offer one (search another kind)` }), state };
      }
      const anchor =
        (typeof args.around === "string" ? state.candidates.find((c) => c.id === args.around)?.coordinates : undefined) ??
        state.origin;
      if (!anchor) {
        return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
      }
      const radius = Math.min(
        MAX_NEARBY_RADIUS_M,
        num(args.radius_m) ?? (state.params.radiusKm ? state.params.radiusKm * 1000 : DEFAULT_NEARBY_RADIUS_M),
      );
      const wanted = Math.min(MAX_RESULTS_TO_MODEL, Math.round(num(args.count) ?? 3));
      const avoid = state.avoid;
      if (placesGate && !(await placesGate.take())) return { output: JSON.stringify({ error: "place search limit reached for today: tell the walker" }), state };
      const places = (await searchNearbyPlaces(category, anchor, radius, 20, true)).filter(
        (p) => !avoid?.placeIds.includes(p.placeId) && !avoid?.spots.some((s) => haversineDistance(s, p.coordinates) <= 40) && !state.exclude?.placeIds.includes(p.placeId),
      );
      const town = await townOf(state.params.stayInArea);
      const judgedTown = places.map((p) => ({ p, in: state.params.stayInArea ? placedIn(p, town) : true }));
      const inTown = judgedTown.filter((x) => x.in === true).map((x) => x.p);
      const unplaced = judgedTown.filter((x) => x.in === "unknown").length;
      // Never quietly hand back places outside the town the walker asked to stay in.
      if (state.params.stayInArea && inTown.length === 0 && places.length > 0) {
        return { output: JSON.stringify({ error: `no ${category} places found inside ${state.params.stayInArea}: tell the walker, do not use places outside it` }), state };
      }
      const ranked = inTown
        .map((p) => ({
          id: "",
          name: p.name,
          coordinates: p.coordinates,
          category,
          ...(isLodgingTypes(p.primaryType, p.types) ? { lodging: true } : {}),
          ...(category === "other" && isAddressLike(p.primaryType, p.types) ? { addressLike: true } : {}),
          ...(p.primaryType ? { googleType: p.primaryType } : {}),
          ...themeTag(p),
          placeId: p.placeId,
          distanceMeters: Math.round(haversineDistance(anchor, p.coordinates)),
          ...(p.rating !== undefined ? { rating: p.rating, ratingCount: p.ratingCount } : {}),
          ...(p.openNow === false ? { openNow: false } : {}),
          ...(p.hours ? { hours: p.hours } : {}),
          ...(p.wheelchairEntrance !== undefined ? { wheelchairEntrance: p.wheelchairEntrance } : {}),
          ...(p.area ? { area: p.area } : {}),
        }))
        // Near first; a better-rated place may edge ahead (one star is worth about 400 m), but only inside the radius that was asked for.
        .sort((a, b) => a.distanceMeters - (placeScore(a) - RATING_PRIOR_SCORE) * RATING_M_PER_STAR - (b.distanceMeters - (placeScore(b) - RATING_PRIOR_SCORE) * RATING_M_PER_STAR));
      const picked = args.spread === true ? pickSpread(ranked, wanted, anchor) : ranked.slice(0, wanted);
      const found = addCandidates(state, picked);
      const checked = Boolean(town.boundary || town.area);
      const unchecked = !state.params.stayInArea
        ? ""
        : !checked
          ? `\nNOTE: ${state.params.stayInArea} could not be looked up, so these places were not checked against it: tell the walker.`
          : unplaced
            ? `\nNOTE: ${unplaced} places with no town in their address were left out.`
            : "";
      return { output: found.length ? compact(found) + unchecked : JSON.stringify({ error: "nothing found" }), state };
    }

    if (name === "set_stop_plan") {
      const plans = { ...(state.params.stops ?? {}) };
      const clamped: string[] = [];
      const unknown: string[] = [];
      for (const raw of Array.isArray(args.stops) ? args.stops : []) {
        const e = raw as Record<string, unknown>;
        const id = typeof e.id === "string" ? e.id : "";
        if (id !== "end" && !state.candidates.some((c) => c.id === id)) {
          unknown.push(id);
          continue;
        }
        const plan: StopPlan = { ...plans[id] };
        if (typeof e.dwell_min === "number" && Number.isFinite(e.dwell_min) && e.dwell_min >= 0) {
          plan.dwellMin = Math.min(e.dwell_min, MAX_DWELL_MIN);
          if (plan.dwellMin !== e.dwell_min) clamped.push(`${id} dwell`);
        }
        if (typeof e.pace_min_per_km === "number" && Number.isFinite(e.pace_min_per_km) && e.pace_min_per_km > 0) {
          plan.pace = clampPace(e.pace_min_per_km);
          if (plan.pace !== e.pace_min_per_km) clamped.push(`${id} pace`);
        } else if (e.pace === "brisk" || e.pace === "normal" || e.pace === "stroll") {
          plan.pace = e.pace;
        }
        for (const [key, field] of [["arrive_after", "arriveAfter"], ["arrive_before", "arriveBefore"]] as const) {
          const v = e[key];
          if (typeof v === "string" && parseHHMM(v) !== null) plan[field] = v.trim();
        }
        plans[id] = plan;
      }
      for (const id of Array.isArray(args.clear_ids) ? args.clear_ids : []) if (typeof id === "string") delete plans[id];
      if (unknown.length && Object.keys(plans).length === Object.keys(state.params.stops ?? {}).length && !Array.isArray(args.clear_ids)) {
        return { output: JSON.stringify({ error: `unknown stop id: ${unknown.join(", ")}: find the place first`, ...(clamped.length ? { clamped } : {}) }), state };
      }
      if (Object.keys(plans).length) state.params.stops = plans;
      else delete state.params.stops;
      return { output: JSON.stringify({ ok: true, plans: state.params.stops ?? {}, ...(unknown.length ? { unknown_ids: unknown } : {}), ...(clamped.length ? { clamped } : {}), next: "call estimate_walk again to see the new times" }), state };
    }

    if (name === "set_stop_order") {
      if (args.clear === true) {
        delete state.params.order;
        return { output: JSON.stringify({ ok: true, order: null }), state };
      }
      const known = (ref: unknown): ref is string => typeof ref === "string" && (ref.startsWith("kind:") ? state.candidates.some((c) => c.category === ref.slice(5)) : state.candidates.some((c) => c.id === ref));
      const order: StopOrder = { ...state.params.order };
      const bad: string[] = [];
      for (const [key, field] of [["first", "first"], ["last", "last"], ["end_at", "endAt"]] as const) {
        const v = args[key];
        if (v === undefined) continue;
        if (known(v)) order[field] = v;
        else bad.push(String(v));
      }
      if (Array.isArray(args.before)) {
        const pairs = args.before.flatMap((raw) => {
          const e = raw as Record<string, unknown>;
          if (known(e.a) && known(e.b) && e.a !== e.b) return [[e.a, e.b] as [string, string]];
          bad.push(`${String(e.a)}/${String(e.b)}`);
          return [];
        });
        const all = [...(order.before ?? []), ...pairs];
        order.before = all.slice(0, 8);
        if (all.length > 8) bad.push(`${all.length - 8} extra before-pair(s) dropped (max 8)`);
      }
      // The app's own default loop gives way to an end point; a loop the walker asked for is a conflict to ask about.
      if (order.endAt && state.params.appLoop) dropAppLoop(state);
      if (order.endAt && state.params.endDistanceKm === 0) {
        return { output: JSON.stringify({ error: "end_at conflicts with a loop (back at the start): ask the walker which one they want, then clear the other with set_walk_params clear [loop] or set_stop_order clear" }), state };
      }
      if (order.endAt && order.last && order.endAt !== order.last) {
        return { output: JSON.stringify({ error: "last and end_at name different stops: the walk can only end at one. Ask which, then clear with set_stop_order clear" }), state };
      }
      if (bad.length && !order.first && !order.last && !order.endAt && !order.before?.length) return { output: JSON.stringify({ error: `unknown ref: ${bad.join(", ")}` }), state };
      state.params.order = order;
      return { output: JSON.stringify({ ok: true, order, ...(bad.length ? { unknown_refs: bad } : {}), next: "call estimate_walk again" }), state };
    }

    if (name === "set_breaks") {
      if (args.clear === true) {
        delete state.params.breaks;
        delete state.params.meals;
        return { output: JSON.stringify({ ok: true, breaks: null }), state };
      }
      const rest = num(args.rest_min);
      const everyMin = num(args.rest_every_min);
      const everyKm = num(args.rest_every_km);
      if (rest && (everyMin || everyKm)) state.params.breaks = { minutes: Math.min(rest, 120), ...(everyMin ? { everyMin } : {}), ...(everyKm ? { everyKm } : {}) };
      else if (rest || everyMin || everyKm) return { output: JSON.stringify({ error: "a rest needs rest_min and rest_every_min or rest_every_km" }), state };
      if (Array.isArray(args.meals)) {
        const meals = args.meals.flatMap((raw) => {
          const e = raw as Record<string, unknown>;
          const minutes = num(e.minutes);
          return typeof e.from === "string" && typeof e.to === "string" && parseHHMM(e.from) !== null && parseHHMM(e.to) !== null && minutes ? [{ from: e.from.trim(), to: e.to.trim(), minutes: Math.min(minutes, 240) }] : [];
        });
        if (meals.length) state.params.meals = meals.slice(0, 4);
      }
      return { output: JSON.stringify({ ok: true, breaks: state.params.breaks ?? null, meals: state.params.meals ?? [], next: "call estimate_walk again" }), state };
    }

    if (name === "set_clock") {
      if (args.clear === true) {
        delete state.params.startAt;
        delete state.params.endBy;
        return { output: JSON.stringify({ ok: true, startAt: null }), state };
      }
      const tz = zoneOf(state.params);
      let movedToTomorrow = false;
      if (typeof args.start_in_hours === "number" && args.start_in_hours >= 0 && args.start_in_hours < 72) state.params.startAt = Date.now() + Math.round(args.start_in_hours * 3600000);
      else if (typeof args.start_time === "string") {
        const at = tz ? nextLocalTime(args.start_time, tz, Date.now()) : null;
        if (at === null) return { output: JSON.stringify({ error: tz ? `could not read start_time "${args.start_time}" (use HH:MM)` : "the walker's time zone is unknown: use start_in_hours" }), state };
        state.params.startAt = at;
        movedToTomorrow = (localTimeOnDay(args.start_time, tz!, Date.now()) ?? Infinity) < Date.now() - 5 * 60000;
      }
      if (typeof args.end_by === "string") {
        if (parseHHMM(args.end_by) === null) return { output: JSON.stringify({ error: "end_by must be HH:MM" }), state };
        state.params.endBy = args.end_by.trim();
      }
      const off = state.params.startAt !== undefined && tz ? (tzOffsetMin(tz, state.params.startAt) ?? 0) : 0;
      return { output: JSON.stringify({ ok: true, ...(state.params.startAt !== undefined ? { start: formatClock(state.params.startAt, off), ...(movedToTomorrow ? { day: "tomorrow (that time has already passed today): say so" } : {}), zone: tz } : {}), end_by: state.params.endBy ?? null, next: "call estimate_walk again" }), state };
    }

    if (name === "set_transit") {
      if (args.back !== true) {
        delete state.params.transit;
        return { output: JSON.stringify({ ok: true, transit: null }), state };
      }
      dropAppLoop(state);
      if (state.params.endDistanceKm === 0) return { output: JSON.stringify({ error: "a ride back conflicts with a loop (back at the start by walking): ask which one they want, then clear the loop with set_walk_params clear [loop]" }), state };
      state.params.transit = { back: true };
      return { output: JSON.stringify({ ok: true, transit: { back: true }, next: state.params.startAt === undefined ? "ask when they start (set_clock), then call estimate_walk" : "call estimate_walk again" }), state };
    }

    if (name === "set_start") {
      const c = state.candidates.find((x) => x.id === args.candidate_id);
      if (!c) return { output: JSON.stringify({ error: "unknown candidate id" }), state };
      if (typeof args.area === "string") {
        const footprint = await fetchTownFootprint(args.area);
        const town = await fetchTownArea(args.area);
        const from = state.origin ? googlePlaceAt(state, state.origin) : undefined;
        const known = from ? (town ? inArea(from.area!, town, from.coordinates) : "unknown") : undefined;
        const inside = known !== undefined ? (known === "unknown" ? null : known) : state.origin && footprint ? insideBoundary(state.origin, footprint, 0) : null;
        if (state.origin && inside !== false) {
          return {
            output: JSON.stringify({
              ok: true, start_source: "current_location", inside_area: inside,
              next: inside
                ? "Already inside the requested town: keep this exact start and continue planning now. Do not ask where to start or offer to drop the area rule."
                : "Town membership could not be verified. Keep the existing start and continue planning; never claim it is outside the town.",
            }),
            state,
          };
        }
        const outside = c.area ? Boolean(town) && inArea(c.area, town!, c.coordinates) === false : Boolean(footprint) && !insideBoundary(c.coordinates, footprint!, 0);
        if (outside) {
          return { output: JSON.stringify({ error: "the candidate is outside the requested town: search for a start in that town; keep the area rule" }), state };
        }
        state.origin = c.coordinates;
        return {
          output: JSON.stringify({
            ok: true, start: c.name, start_source: "named_area", inside_area: inside,
            next: "Continue finding places and planning from this start in this same turn. The server will announce the default start and ask okay without waiting for an answer. Do not offer to remove the area rule or pause for start confirmation. Other safety/route confirmations still apply.",
          }),
          state,
          defaultAreaStart: { name: c.name, coordinates: c.coordinates },
        };
      }
      state.origin = c.coordinates;
      return { output: JSON.stringify({ ok: true, start: c.name }), state };
    }

    if (name === "set_walk_params") {
      // A stroller / wheelchair route only when this chat asked for it: a remembered fact alone, or a mode the walker
      // turned off, is asked about first (the route decides `accessAllowed` from the chat's words).
      if (isAccess(args.access) && args.access !== state.params.access && state.accessAllowed === false) {
        return {
          output: JSON.stringify({ error: "not done, nothing changed: the walker did not ask for a stroller / wheelchair route in this chat (it is only in the remembered facts, or they turned it off). Call set_walk_params again without access, and ask them in plain words whether to plan for it; set it only after they say yes." }),
          state,
        };
      }
      let t = num(args.time_minutes);
      const add = num(args.add_minutes);
      if (add) {
        const base = state.current?.remainingMin ?? state.current?.totalMin;
        if (base === undefined) return { output: JSON.stringify({ error: "no walk on the map to extend: ask how long the whole walk should be" }), state };
        t = Math.round(base + add);
      }
      if (t) state.timeSetThisTurn = true;
      const r = num(args.radius_km);
      const e = typeof args.end_distance_km === "number" && args.end_distance_km >= 0 ? args.end_distance_km : undefined;
      const kmhArg = num(args.speed_kmh);
      if (num(args.pace_min_per_km) && (num(args.pace_min_per_km) as number) < 6) {
        return { output: JSON.stringify({ error: "pace_min_per_km is minutes per km (a normal walk is 12-18; 4 km/h = 15). For a speed in km/h use speed_kmh" }), state };
      }
      const p = kmhArg ? Math.round((60 / Math.min(8, Math.max(1.5, kmhArg))) * 10) / 10 : num(args.pace_min_per_km);
      const w = num(args.max_walk_km);
      if (e === 0 && (state.params.order?.endAt || state.params.transit?.back)) {
        return { output: JSON.stringify({ error: "a loop (back at the start) conflicts with end_at / the ride home: ask the walker which one they want, then clear the other first" }), state };
      }
      // Dropping a safety rule needs a second step: refuse now, allow only after the walker's next message (see turn.ts).
      const asked = new Set<string>(
        (Array.isArray(args.clear) ? args.clear : []).filter((x: unknown): x is string => typeof x === "string" && SAFETY_CLEAR.has(x)),
      );
      if (args.access === "none") asked.add("access");
      if (args.avoid_dangerous === false) asked.add("avoid_dangerous");
      if (asked.size) {
        const pending = state.safetyClear;
        if (pending?.armed && [...asked].every((x) => pending.rules.includes(x))) {
          delete state.safetyClear;
        } else {
          state.safetyClear = { rules: [...asked], armed: false };
          return {
            output: JSON.stringify({ error: "not done: dropping a safety rule needs the walker to confirm it. Ask the walker in plain words whether to drop it, change nothing else about it, and wait for the answer." }),
            state,
          };
        }
      }
      if (w) state.params.maxWalkKm = w;
      state.limitsSettled = true;
      if (t) state.params.timeMinutes = t;
      if (r) state.params.radiusKm = r;
      // A loop that walks the same street back is an out-and-back: a new loop implies no street twice, unless the walker said otherwise.
      if (e === 0 && state.params.endDistanceKm !== 0 && typeof args.no_repeat !== "boolean" && state.params.noRepeat === undefined) {
        state.params.noRepeat = true;
        state.noRepeatFromLoop = true;
      }
      // Whatever the walker says about where the walk ends is theirs, not the app's default loop.
      if (e !== undefined) { delete state.params.appLoop; if (e === 0) delete state.params.noLoop; state.params.endDistanceKm = e; state.endSetThisTurn = true; }
      if (p) { state.params.paceMinPerKm = p; state.paceSetThisTurn = true; }
      if (typeof args.no_repeat === "boolean") {
        state.params.noRepeat = args.no_repeat;
        delete state.params.appLoop;
        delete state.noRepeatFromLoop;
      }
      if (typeof args.avoid_dangerous === "boolean") state.params.avoidDangerous = args.avoid_dangerous;
      if (Array.isArray(args.via_streets)) {
        const via = args.via_streets.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => cleanUntrustedText(x, 60)).filter(Boolean);
        state.params.viaStreets = [...new Set([...(state.params.viaStreets ?? []), ...via])].slice(0, 4);
      }
      if (isAccess(args.access)) {
        state.params.access = args.access;
        delete state.accessOff;
      } else if (args.access === "none") {
        delete state.params.access;
        state.accessOff = true;
      }
      const grade = num(args.max_grade_pct);
      if (grade && grade <= 30) state.params.maxGradePct = grade;
      if (typeof args.stay_in_area === "string" && args.stay_in_area.trim()) state.params.stayInArea = cleanUntrustedText(args.stay_in_area, 80);
      if (Array.isArray(args.avoid_streets)) {
        const streets = args.avoid_streets.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => cleanUntrustedText(x, 60)).filter(Boolean);
        state.params.avoidStreets = [...new Set([...(state.params.avoidStreets ?? []), ...streets])].slice(0, 10);
      }
      const kinds = Array.isArray(args.exclude_categories) ? args.exclude_categories.filter((c): c is AttractionCategory => CATEGORIES.includes(c as AttractionCategory)) : [];
      const places = (Array.isArray(args.exclude_places) ? args.exclude_places : []).flatMap((id) => state.candidates.find((c) => c.id === id)?.placeId ?? []);
      if (kinds.length || places.length) {
        state.exclude = {
          categories: [...new Set([...(state.exclude?.categories ?? []), ...kinds])].slice(0, 10),
          placeIds: [...new Set([...(state.exclude?.placeIds ?? []), ...places])].slice(0, 40),
        };
        state.excludeSetThisTurn = true;
      }
      const cleared: string[] = [];
      const ignored: string[] = [];
      for (const rule of Array.isArray(args.clear) ? args.clear : []) {
        if (rule === "no_repeat") {
          delete state.params.noRepeat;
          delete state.noRepeatFromLoop;
        }
        else if (rule === "stay_in_area") delete state.params.stayInArea;
        else if (rule === "avoid_streets") delete state.params.avoidStreets;
        else if (rule === "avoid_dangerous") delete state.params.avoidDangerous;
        else if (rule === "via_streets") delete state.params.viaStreets;
        else if (rule === "time_minutes" || rule === "time") delete state.params.timeMinutes;
        else if (rule === "max_walk_km" || rule === "max_walk") delete state.params.maxWalkKm;
        else if (rule === "loop" || rule === "end_distance") {
          // No loop for this chat: the app's default stays off too.
          state.params.noLoop = true;
          delete state.params.appLoop;
          delete state.params.endDistanceKm;
          if (state.noRepeatFromLoop) {
            delete state.params.noRepeat;
            delete state.noRepeatFromLoop;
          }
        }
        else if (rule === "access") {
          delete state.params.access;
          state.accessOff = true;
        }
        else if (rule === "max_grade") delete state.params.maxGradePct;
        else if (rule === "exclusions") delete state.exclude;
        else if (rule === "theme") {
          delete state.params.theme;
          state.params.focus = { types: [], strict: false, from: "words", off: true };
        }
        else {
          ignored.push(String(rule));
          continue;
        }
        cleared.push(String(rule));
      }
      return { output: JSON.stringify({ ok: true, params: state.params, cleared, ...(state.exclude ? { excluded: state.exclude.categories } : {}), ...(ignored.length ? { ignored } : {}) }), state };
    }

    if (name === "ask_limits") {
      return { output: JSON.stringify({ ok: true, shown: true }), state, askLimits: true };
    }

    if (name === "accept_offer") {
      const n = typeof args.option === "number" ? Math.round(args.option) : 0;
      return acceptOffer(n - 1, state, budget);
    }

    if (name === "offer_choices") {
      const options = Array.isArray(args.options)
        ? args.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0).map((o) => o.trim().slice(0, 40)).slice(0, 6)
        : [];
      if (options.length < 2) return { output: JSON.stringify({ error: "need 2-6 options" }), state };
      if (options.some((o) => CLAIMS_A_ROUTE.test(o))) {
        return { output: JSON.stringify({ error: "chips may not state a route's distance or time: the app writes those on its own chips from a real check. Offer the options without numbers, or check a route with estimate_walk." }), state };
      }
      return { output: JSON.stringify({ ok: true, shown: true }), state, choices: options };
    }

    if (name === "remember") {
      const fact = typeof args.fact === "string" ? cleanUntrustedText(args.fact, 120) : "";
      if (fact.length < 3) return { output: JSON.stringify({ error: "fact too short" }), state };
      const replaces = storedFact(args.replaces, state.knownFacts);
      return { output: JSON.stringify({ ok: true, offered: fact, note: "the walker confirms it with a tap; do not say it is saved" }), state, proposedMemory: { kind: "fact", text: fact, ...(replaces ? { replaces } : {}) } };
    }

    if (name === "remember_walked_place") {
      const c = state.candidates.find((x) => x.id === args.candidate_id);
      if (!c) return { output: JSON.stringify({ error: "unknown candidate_id: call search_place first" }), state };
      const walkedOn = typeof args.walked_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.walked_on) ? args.walked_on : undefined;
      const proposal: ProposedMemory =
        c.category === "area"
          ? { kind: "walked", source: "area", placeRef: c.name, text: c.name, ...(walkedOn ? { walkedOn } : {}) }
          : GOOGLE_PLACE_ID.test(c.placeId)
            ? { kind: "walked", source: "google", placeRef: c.placeId, text: c.name, ...(walkedOn ? { walkedOn } : {}) }
            : // No Google id (a point on a walk, a street): a map point.
              { kind: "walked", source: "osm", placeRef: `${c.coordinates.lat.toFixed(4)},${c.coordinates.lng.toFixed(4)}`, text: c.name, ...(walkedOn ? { walkedOn } : {}) };
      return { output: JSON.stringify({ ok: true, offered: c.name, note: "the walker confirms it with a tap; do not say it is saved" }), state, proposedMemory: proposal };
    }

    if (name === "find_clean_walk") {
      delete state.params.acceptRoughKm;
      const origin = state.origin;
      if (!origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
      delete state.focusShort;
      if (needsFocusSearch(state)) {
        const searched = await findFocusPlaces(state, undefined, placesGate);
        if (nothingChosen(state)) return searched;
      }
      const count = Math.min(6, Math.max(2, Math.round(num(args.count) ?? 5)));
      const must = (Array.isArray(args.must_ids) ? args.must_ids : [])
        .map((id) => state.candidates.find((c) => c.id === id))
        .filter((c): c is Candidate => Boolean(c))
        .slice(0, count);
      // Streets the walk must go along: one point on the nearest matching street becomes a zero-minute stop.
      const missingVia: string[] = [];
      const viaBoundary = state.params.stayInArea ? await fetchTownBoundary(state.params.stayInArea) : null;
      const realMust = must.length;
      for (const street of state.params.viaStreets ?? []) {
        let point = state.candidates.find((c) => c.placeId === `via:${street}`);
        if (!point) {
          const ways = (await fetchForbiddenWays(origin, 3000, { streets: [street] })).filter((w) => w.path.length >= 2);
          const near = ways.sort((a, b) => haversineDistance(origin, a.path[0]) - haversineDistance(origin, b.path[0]))[0];
          let at: Candidate["coordinates"] | undefined = near?.path[Math.floor(near.path.length / 2)];
          if (!at) {
            // The map-data service may be down: Nominatim can still place a street near the start.
            try {
              const hit = (await searchPlaces(state.params.stayInArea ? `${street}, ${state.params.stayInArea}` : street, 1, origin))[0];
              at = hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : undefined;
            } catch {
              at = undefined;
            }
          }
          // Street names repeat from town to town: a hit outside the town the walker named is the wrong street.
          if (at && viaBoundary && !insideBoundary(at, viaBoundary)) at = undefined;
          if (!at) {
            missingVia.push(street);
            continue;
          }
          point = addCandidates(state, [{ id: "", name: street, coordinates: at, category: "area", placeId: `via:${street}` }])[0];
        }
        must.push(point);
      }
      // An open walk is a loop unless the walker said otherwise (default-shape.ts).
      applyDefaultShape(state, must.slice(0, realMust), true);
      const env = await loadEnv(origin, state.params);
      const loop = state.params.endDistanceKm === 0;
      const focus = activeFocus(state.params);
      const strict = focus?.strict === true;
      const food = Boolean(focus?.types.includes("food_markets"));
      const chosenKind = (c: Candidate) => matchedTypes(c, state.params).length > 0;
      const offMust = strict ? must.slice(0, realMust).filter((c) => !chosenKind(c)) : [];
      if (offMust.length) {
        return { output: JSON.stringify({ error: `${offMust.map((c) => c.id).join(", ")} is not part of the walk's theme: leave it out` }), state };
      }
      const poolTown = await townOf(state.params.stayInArea);
      const usable = state.candidates
        .filter((c) => !saidNo(c, state) && (!strict || chosenKind(c)))
        .filter((c) => c.category !== "area" && !must.includes(c) && haversineDistance(origin, c.coordinates) > 150 && ((state.current?.ids ?? []).includes(c.id) || placedIn(c, poolTown) === true))
        .sort((a, b) => haversineDistance(origin, a.coordinates) - haversineDistance(origin, b.coordinates));
      // The chosen types get their own room in the pool, so nearer places of other kinds cannot push them all out.
      const pool = focus && !strict
        ? [...usable.filter(chosenKind).slice(0, SEARCH_POOL_CHOSEN), ...usable.filter((c) => !chosenKind(c))].slice(0, SEARCH_POOL_MAX)
        : usable.slice(0, SEARCH_POOL_MAX);
      let need = count - realMust; // via points are not stops the walker counts
      // A themed walk is shorter rather than padded: what fits the theme, with one sit-down meal at most, is all there is.
      let fewer = false;
      if (strict) {
        const meals = food ? pool.filter((c) => c.themeKind === "meal").length : 0;
        const mealRoom = must.some((c) => c.themeKind === "meal") ? 0 : 1;
        const most = pool.length - meals + Math.min(meals, mealRoom);
        if (most < need && most + realMust > 0) {
          need = Math.max(0, most);
          fewer = true;
        }
      }
      if (pool.length < need) {
        return { output: JSON.stringify({ error: `only ${pool.length + must.length} usable places found; call find_nearby for more kinds first` }), state };
      }
      const all = [...must, ...pool];
      const home = state.params.endDistanceKm === 0 ? state.loopHome : undefined;
      const spots = [origin, ...all.map((c) => c.coordinates), ...(home ? [home] : [])];
      let full: number[][];
      let approx = false;
      try {
        if (matrixCoolingDown()) throw new Error("matrix cooling down");
        // A wheelchair walker gets the wheelchair matrix, so places it cannot reach (null pairs) drop out before any real routing.
        const m = await getMatrix({ locations: spots.map(toOrsCoord), profile: routeModeFor(state.params.access)?.profile, options: routeModeFor(state.params.access)?.options } as Parameters<typeof getMatrix>[0]);
        full = m.distances as number[][];
      } catch (err) {
        // Matrix quota used up or service down: straight lines x1.3 order the sets; the real routes below are still checked.
        noteMatrixError(err);
        approx = true;
        full = spots.map((a) => spots.map((b) => haversineDistance(a, b) * 1.3));
      }
      if (home) full = closingAtHome(full);
      const pace = (state.params.paceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM) * (state.params.access ? ACCESS_PROFILES[state.params.access].paceFactor : 1);
      const { timeMinutes, maxWalkKm } = state.params;
      // Every combination of the pool, ordered as a loop; keep those within the limits, most spread out first.
      const scored: Array<{ idx: number[]; spacing: number; rating: number; doubled?: number }> = [];
      let closest: { idx: number[]; over: number } | null = null;
      let closedSets = 0;
      let allowClosed = false;
      // Preferred: how many stops of the chosen types a set must hold, and every type that has a place gets one while
      // there is room (in the order the walker picked them). Both give way, one step at a time, when nothing fits.
      const held = [...must, ...pool];
      const present = (focus?.types ?? []).filter((t) => held.some((c) => matchedTypes(c, state.params).includes(t)));
      let floor = focus && !strict ? Math.min(minFocus(need + realMust), held.filter(chosenKind).length) : 0;
      let balance = Boolean(focus && !strict);
      const consider = (chosen: number[]) => {
        const idx = [...must.map((_, i) => i + 1), ...chosen.map((i) => i + 1 + must.length)];
        const sub = [0, ...idx].map((a) => [0, ...idx].map((b) => full[a]?.[b] ?? Infinity));
        const stopsHere = idx.map((i) => all[i - 1]);
        if (food && tooManyMeals(stopsHere)) return;
        if (floor && stopsHere.filter(chosenKind).length < floor) return;
        if (balance) {
          const room = stopsHere.filter((c) => c.category !== "area").length;
          if (present.slice(0, room).some((t) => !stopsHere.some((c) => matchedTypes(c, state.params).includes(t)))) return;
        }
        const rawOrder = (state.params.order ? bestOrderWithRules(sub, loop && !state.params.order.endAt, stopsHere, state.params.order) : null) ?? bestOrder(sub, loop);
        const order = rawOrder.map((i) => idx[i - 1]);
        let at = 0;
        let meters = 0;
        const legKms: number[] = [];
        for (const j of order) {
          const d = full[at]?.[j] ?? Infinity;
          meters += d;
          legKms.push(d / 1000);
          at = j;
        }
        if (loop) {
          const back = full[at]?.[0] ?? Infinity;
          meters += back;
          legKms.push(back / 1000);
        }
        const t = timeline(order.map((i) => ({ id: all[i - 1].id, visitMin: visitMinutesAt(all[i - 1], state.params) })), legKms, state.params.stops, pace, null, state.params.breaks);
        if (!allowClosed && closedOnArrival(scheduleFor(state.params, order.map((i) => all[i - 1]), t).rules)) {
          closedSets += 1;
          return;
        }
        const over = Math.max(maxWalkKm ? meters / (maxWalkKm * 1100) : 0, timeMinutes ? t.totalMin / timeMinutes : 0);
        if (over > 1) {
          // Nothing may fit: keep the set that overshoots least, so the walker is shown real numbers instead of "impossible".
          if (!closest || over < closest.over) closest = { idx: order, over };
          return;
        }
        let spacing = Infinity;
        for (const a of idx) for (const b of idx) if (a < b) spacing = Math.min(spacing, haversineDistance(all[a - 1].coordinates, all[b - 1].coordinates));
        const rating = idx.reduce((s, i) => s + placeScore(all[i - 1]) + (focus && chosenKind(all[i - 1]) ? FOCUS_RATING_BONUS : 0), 0) / idx.length;
        const doubled = food ? Number(repeatsBackToBack(order.map((i) => all[i - 1].themeKind))) : 0;
        scored.push({ idx: order, spacing, rating, doubled });
      };
      let seen = 0;
      const walk = (start: number, chosen: number[]) => {
        if (seen > SEARCH_COMBOS_MAX) return;
        if (chosen.length === need) {
          seen += 1;
          consider(chosen);
          return;
        }
        for (let i = start; i < pool.length; i++) walk(i + 1, [...chosen, i]);
      };
      // Closed on arrival: a themed walk gets shorter. With nothing open at all, the closed sets are judged anyway,
      // so the verdict can say which place is closed and what could be dropped.
      let firstClosest: { idx: number[]; over: number } | null = null;
      for (;;) {
        seen = 0;
        walk(0, []);
        if (scored.length) break;
        // The nearest miss that kept the most of the chosen types is the one to show if nothing ever fits.
        firstClosest ??= closest;
        if (balance || floor > 0) {
          if (balance) balance = false;
          else floor -= 1;
          closest = null;
          closedSets = 0;
          continue;
        }
        closest = firstClosest ?? closest;
        if (closest || !closedSets) break;
        if (strict && need > 1) {
          need -= 1;
          fewer = true;
        } else if (!allowClosed) allowClosed = true;
        else break;
        closedSets = 0;
      }
      // Every set here already meets the limits: most spread out first, and among equally spread sets the better-rated one.
      scored.sort((a, b) => (a.doubled ?? 0) - (b.doubled ?? 0) || Math.round(b.spacing / SPACING_BUCKET_M) - Math.round(a.spacing / SPACING_BUCKET_M) || b.rating - a.rating || b.spacing - a.spacing);
      if (!scored.length && closest) scored.push({ idx: (closest as { idx: number[] }).idx, spacing: 0, rating: 0 });
      const score = (v: Verdict) => v.rules.filter((r) => r.status === "not_met").length * 100 + brokenKm(v);
      let best: { stops: Candidate[]; verdict: Verdict } | null = null;
      let routed = 0;
      let noRoute = 0;
      for (const { idx } of scored.slice(0, SEARCH_ROUTE_BUDGET)) {
        const stops = idx.map((i) => all[i - 1]);
        const r = await routeAndJudge(origin, stops, state.params, [], { alternatives: false, orderSearch: false, budget, env, loopHome: state.loopHome });
        if (r.verdict.unavailable) {
          if (r.verdict.noRoute) {
            noRoute += 1;
            continue;
          } // the router answered "no route" for this set: another set may work
          break; // no route could be built (budget or router down): more sets will not help
        }
        routed += 1;
        // A repeat on the app's own loop is no failure, but a set that repeats less still wins: keep looking within the budget.
        const softKm = r.verdict.rules.find((x) => x.soft)?.value ?? 0;
        if (settled(r.verdict) && !softKm) {
          best = { stops, verdict: r.verdict };
          break;
        }
        if (!best || score(r.verdict) < score(best.verdict)) best = { stops, verdict: r.verdict };
      }
      if (!best) return { output: JSON.stringify({ error: noRoute > 0 && routed === 0 ? "the router found no route for any set of these places; try other places or a different area" : scored.length ? "routes could not be built just now; try again in a minute" : "no set of places fits the time and distance limits; find more places or relax a limit", tried: scored.length }), state };
      // The chosen set gets the full check: best visiting order and, if it still breaks a rule, the alternatives.
      let judged = await routeAndJudge(origin, best.stops, state.params, sparesFor(pool, state), { env, budget, loopHome: state.loopHome });
      if (state.params.transit?.back && !judged.verdict.unavailable) {
        const last = [...best.stops, ...pool].find((c) => c.id === judged.orderIds[judged.orderIds.length - 1]);
        if (last) judged = { ...judged, verdict: await withTransitBack(judged.verdict, last.coordinates, origin, state.params) };
      }
      // The app's own loop is never the reason a search comes back empty-handed: look again without it.
      if (state.params.appLoop && judged.verdict.broken && !judged.verdict.unavailable && !state.appLoopTried) {
        const open: AssistantState = { ...state, appLoopTried: true };
        dropAppLoop(open);
        const run = await runTool(name, rawArgs, open, budget, loadWalks, placesGate, makeVariantFn);
        if ((JSON.parse(run.output) as { found?: boolean }).found === true) return { ...run, state: { ...run.state, appLoopTried: true, appShape: { open: true } } };
      }
      state.checks = rememberCheck(state, best.stops.map((s) => s.id), false, judged);
      state.appSets = [...(state.appSets ?? []), best.stops.map((s) => s.id).sort().join()].slice(-5);
      if (focus) {
        const mine = best.stops.filter((c) => c.category !== "area");
        const got = mine.filter(chosenKind).length;
        const gone = focus.types.filter((t) => !state.candidates.some((c) => matchedTypes(c, state.params).includes(t)));
        if (got < minFocus(mine.length) || (strict && fewer) || (gone.length && focus.types.length > 1)) {
          state.focusShort = { found: got, others: mine.length - got, missing: focus.types.length > 1 ? gone : [] };
        }
      }
      const byId = new Map(best.stops.map((s) => [s.id, s.name]));
      return {
        output: JSON.stringify({
          found: !judged.verdict.broken,
          all_rules_met: judged.verdict.ok,
          stop_ids: judged.orderIds,
          stops: judged.orderIds.map((id) => byId.get(id)),
          verdict: forModel(judged.verdict),
          ...(judged.alternatives?.length ? { alternatives: publicAlternatives(judged.alternatives) } : {}),
          ...(missingVia.length ? { streets_not_found: missingVia } : {}),
          sets_checked: routed,
          ...(fewer ? { fewer_than_asked: `only ${best.stops.length} stops fit the walk's theme: say so, do not add another kind of place` } : {}),
          ...(approx ? { note_distances: "distances between places are estimates (the matrix service was unavailable); the final route is still checked on real streets" } : {}),
        }),
        state,
        offerDraft: routeOffer(judged, state) ?? null,
      };
    }

    if (name === "check_weather") {
      if (!state.origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
      // The start the walker set (set_clock) wins over the model's argument: the forecast must cover the hours they really walk.
      const startKnown = typeof state.params.startAt === "number";
      const startIn = startKnown ? Math.min(60, Math.max(0, Math.floor((state.params.startAt! - Date.now()) / 3_600_000))) : typeof args.start_in_hours === "number" && args.start_in_hours >= 0 ? Math.min(args.start_in_hours, 60) : 0;
      const minutes = typeof args.duration_minutes === "number" && args.duration_minutes > 0 ? args.duration_minutes : (state.params.timeMinutes ?? 120);
      // Asked and answered today: say what the forecast says nowhere again, and propose no other start.
      if (state.weatherAnswer === localDay(state.params, Date.now())) {
        return { output: JSON.stringify({ ok: true, accepted: true, note: "the walker already chose when to start today: do not ask again or propose another start" }), state };
      }
      try {
        const res = await fetch(forecastUrl(state.origin.lat, state.origin.lng), { headers: { "User-Agent": appUserAgent() }, signal: AbortSignal.timeout(6_000) });
        if (!res.ok) return { output: JSON.stringify({ error: "forecast unavailable: say the weather was not checked" }), state };
        const body = await res.json();
        const hours = parseForecast(body);
        if (hours.length === 0) return { output: JSON.stringify({ error: "forecast unavailable: say the weather was not checked" }), state };
        const issues = assessWalkWindow(hours, startIn, minutes);
        const wet = issues.some((i) => i.kind === "rain" || i.kind === "thunderstorm");
        const dryStart = wet ? nextDryStart(hours, minutes, startIn + 1, hours.length - 1) : null;
        const sunsets = parseSunsets(body);
        const dark = endsAfterDark(hours, sunsets, startIn, minutes);
        // A town food walk after sunset is normal: for a themed walk only rain proposes another start.
        const themed = Boolean(activeFocus(state.params)?.types.every((t) => t === "food_markets"));
        let better = wet || (dark && !themed) ? suggestStart(hours, sunsets, parseSunrises(body), minutes, startIn) : null;
        let dryButClosed = false;
        const zone = zoneOf(state.params);
        const betterAt = better && zone ? localTimeOnDay(better.at, zone, Date.parse(`${better.date}T12:00:00Z`)) : null;
        if (betterAt !== null && state.checks?.[0] && closedAt(state, state.checks[0], betterAt)) {
          better = null;
          dryButClosed = true;
        }
        const recommendation = better
          ? { at: better.at, day: dayLabel(hours[0].time.slice(0, 10), better.date), ...(better.shorterMin ? { shorterMin: better.shorterMin } : {}), sunset: sunsets[better.date]?.slice(11, 16), avoids: [...(wet ? ["rain/thunderstorm"] : []), ...(dark ? ["finishing after sunset"] : [])] }
          : undefined;
        return { output: JSON.stringify({ ok: issues.length === 0, startKnown, ...(recommendation ? { recommendation, next: "propose this recommendation in ONE sentence (start time, why, sunset) plus at most one alternative (shorterMin), then ask one question; do not list the issues separately" } : {}), checkedHours: Math.min(Math.ceil(minutes / 60), Math.max(0, hours.length - Math.floor(startIn))), issues, ...(wet ? { nextDryStartInHours: dryStart, ...(dryStart !== null ? { nextDryStartAt: hours[dryStart].time.slice(11, 16) } : {}), ...(recommendation ? {} : { hint: dryButClosed ? "the places are closed at the dry time: say rain is expected, do not propose a later start" : dryStart === null ? "no dry window in the forecast (about 3 days): say so" : "offer to start later at that time, or pick indoor places" }) } : {}), ...(dark ? { endsAfterDark: true, ...(recommendation ? {} : { note: themed ? "the walk ends after sunset: mention it in a few words, do not propose another start and do not ask about it" : "the walk ends after sunset: say so and prefer lit, busy streets" }) } : {}), attribution: FORECAST_ATTRIBUTION }), state, ...(better ? { offerDraft: weatherOffer(state, better, startKnown) } : {}) };
      } catch {
        return { output: JSON.stringify({ error: "forecast unavailable: say the weather was not checked" }), state };
      }
    }

    if (name === "check_safety") {
      if (!state.origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
      // A start taken from a Google place: its coordinates are not tested against areas. The country in its address says
      // whether the feed covers it, and every active warning there is listed (more than needed, never less).
      const startPlace = googlePlaceAt(state, state.origin);
      const covered = startPlace ? ["ישראל", "Israel"].includes(startPlace.area?.country ?? "") : inSafetyCoverage(state.origin.lat, state.origin.lng);
      if (!covered) return { output: JSON.stringify({ error: "no warning source for this region: say safety warnings were not checked" }), state };
      const startIn = typeof args.start_in_hours === "number" && args.start_in_hours >= 0 ? Math.min(args.start_in_hours, 60) : 0;
      const minutes = typeof args.duration_minutes === "number" && args.duration_minutes > 0 ? args.duration_minutes : (state.params.timeMinutes ?? 120);
      try {
        const res = await fetch(SAFETY_FEED_URL, { headers: { "User-Agent": appUserAgent() }, signal: AbortSignal.timeout(6_000) });
        if (!res.ok) return { output: JSON.stringify({ error: "warnings unavailable: say safety warnings were not checked" }), state };
        const now = new Date(Date.now() + startIn * 3_600_000);
        const all = parseWarnings(await res.text());
        const found = startPlace ? activeWarnings(all, now, minutes / 60).slice(0, 12) : warningsAt(all, state.origin.lat, state.origin.lng, now, minutes / 60);
        const warnings = found.map(({ event, severity, area, onset, expires }) => ({ event: cleanUntrustedText(String(event), 80), severity, area: cleanUntrustedText(String(area), 120), onset, expires }));
        return { output: JSON.stringify({ ok: warnings.length === 0, warnings, ...(startPlace && warnings.length ? { scope: "the whole country, not only this spot: name each with its area" } : {}), attribution: SAFETY_ATTRIBUTION }), state };
      } catch {
        return { output: JSON.stringify({ error: "warnings unavailable: say safety warnings were not checked" }), state };
      }
    }

    if (name === "make_variant") {
      const kind = String(args.kind);
      const walkId = String(args.walk_id);
      if (!makeVariantFn) return { output: JSON.stringify({ error: "variants need a signed-in walker: tell them to sign in" }), state };
      if (kind === "longer" || kind === "add_stop" || kind === "swap_type") {
        // These need new places, so they go through the normal loop: look at the saved walk, then search and build.
        const walks = loadWalks ? await loadWalks().catch(() => []) : [];
        const parent = walks.find((w) => w.id === walkId);
        if (!parent) return { output: JSON.stringify({ error: "no such saved walk: call recall_walks first" }), state };
        return {
          output: JSON.stringify({
            ai: true,
            instruction: `Do not rebuild from scratch. Keep the stops below, then ${kind === "longer" ? "find extra stops nearby to lengthen it" : kind === "add_stop" ? `find a ${String(args.category ?? "place")} near the route to add` : `replace stops with ${String(args.category ?? "the new kind of place")}`}, then estimate_walk and build_walk.`,
            parent: { title: cleanUntrustedText(parent.title, 120), totalMin: parent.totalMin, stops: parent.stops.map((s) => ({ name: cleanUntrustedText(s.name, 120), category: s.category })) },
          }),
          state,
        };
      }
      let request: VariantRequest | null = null;
      if (kind === "reverse") request = { kind: "reverse" };
      else if (kind === "shorter" && typeof args.minutes === "number") request = { kind: "shorter", minutes: args.minutes };
      else if (kind === "skip_stop" && typeof args.stop_name === "string" && args.stop_name.trim()) request = { kind: "skip_stop", stopName: args.stop_name };
      else if (kind === "start_here") {
        if (!state.origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
        request = { kind: "start_here", at: state.origin };
      }
      if (!request) return { output: JSON.stringify({ error: "missing detail: shorter needs minutes, skip_stop needs stop_name" }), state };
      return { output: JSON.stringify(await makeVariantFn(walkId, request)), state };
    }

    if (name === "recall_walks") {
      const limit = typeof args.limit === "number" ? Math.min(10, Math.max(1, Math.round(args.limit))) : 5;
      const contains = typeof args.contains === "string" ? args.contains : undefined;
      const walks = loadWalks ? formatRecalledWalks(await loadWalks().catch(() => []), limit, contains) : [];
      if (walks.length === 0) return { output: JSON.stringify({ error: "no saved walks found: tell the walker so, do not invent any" }), state };
      return { output: JSON.stringify({ walks }), state };
    }

    if (name === "check_nature_hazards") {
      if (!state.origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
      const startIn = typeof args.start_in_hours === "number" && args.start_in_hours >= 0 ? Math.min(args.start_in_hours, 60) : 0;
      const month = new Date(Date.now() + startIn * 3_600_000).getMonth() + 1;
      const seasonal = seasonalNotes(month);
      try {
        const res = await fetch(hazardUrl(state.origin.lat, state.origin.lng, month), { headers: { "User-Agent": appUserAgent() }, signal: AbortSignal.timeout(6_000) });
        if (!res.ok) return { output: JSON.stringify({ error: "wildlife records unavailable: say wildlife was not checked", seasonal }), state };
        return { output: JSON.stringify({ radiusKm: HAZARD_RADIUS_KM, month, records: parseHazardCounts(await res.json()), seasonal, attribution: HAZARD_ATTRIBUTION }), state };
      } catch {
        return { output: JSON.stringify({ error: "wildlife records unavailable: say wildlife was not checked", seasonal }), state };
      }
    }

    if (name === "estimate_walk" || name === "build_walk") {
      const ids = Array.isArray(args.stop_ids) ? args.stop_ids.filter((x): x is string => typeof x === "string") : [];
      const picked = ids
        .map((id) => state.candidates.find((c) => c.id === id))
        .filter((c): c is Candidate => Boolean(c));
      if (picked.length === 0) return { output: JSON.stringify({ error: "no valid stop ids" }), state };
      // Rough ground was accepted for one walk: other stops are another walk, checked strictly again.
      if (state.params.acceptRoughKm !== undefined && picked.map((c) => c.id).sort().join() !== [...state.chosen].sort().join()) delete state.params.acceptRoughKm;
      if (!state.origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
      // An open walk is a loop unless the walker said otherwise (default-shape.ts): soft, never a reason for a refusal.
      applyDefaultShape(state, picked);
      // An estimate of stops that can never be built would only turn into an offer build_walk refuses.
      if (name === "estimate_walk") {
        const searched = needsFocusSearch(state) ? await findFocusPlaces(state, undefined, placesGate) : undefined;
        const never = buildRefusal(picked, state);
        if (never) return { output: JSON.stringify({ error: never, ...(searched ? { theme_places: JSON.parse(searched.output) as unknown } : {}) }), state };
      }
      const ordered = args.ordered === true;
      const est = await estimateWalk(state.origin, picked, (state.params.paceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM) * (state.params.access ? ACCESS_PROFILES[state.params.access].paceFactor : 1), ordered, state.params.endDistanceKm === 0, state.params.stops, { theme: state.params.theme, order: state.params.order, breaks: state.params.breaks, startAt: state.params.startAt, timeZone: zoneOf(state.params), access: state.params.access, home: state.loopHome });
      // One verdict per set of stops: build_walk reuses what estimate_walk / find_clean_walk already checked.
      const cached = name === "build_walk" ? state.checks?.find((c) => c.key === checkKey(picked.map((c2) => c2.id), state.params, ordered)) : undefined;
      let judged: Judged;
      if (cached) {
        judged = { verdict: cached.verdict, orderIds: cached.orderIds, geometry: cached.geometry };
      } else if (needsRouteCheck(state.params)) {
        judged = await routeAndJudge(state.origin, est.order, state.params, sparesFor(state.candidates, state), { orderSearch: !ordered, budget, loopHome: state.loopHome });
      } else {
        // No route rule needs routing, but one route still gives the real distance and the climbing.
        let routed: Judged | null = null;
        try {
          // A place closed on arrival needs ways forward: then the alternatives are worth their routing calls.
          const shut = closedOnArrival(scheduleFor(state.params, est.order, est.t).rules);
          routed = await routeAndJudge(state.origin, est.order, state.params, shut ? sparesFor(state.candidates, state) : [], { alternatives: shut, orderSearch: false, budget, loopHome: state.loopHome });
        } catch {
          routed = null;
        }
        const sched = scheduleFor(state.params, est.order, est.t);
        judged = routed && !routed.verdict.unavailable ? routed : {
          verdict: { ...makeVerdict([...limitRules(state.params, est.walkKm, est.walkMin, est.visitMin, est.approx), ...sched.rules], est.walkKm, est.walkMin, est.visitMin), ...(sched.schedule ? { schedule: sched.schedule } : {}), ...(sched.startAssumedAt !== undefined ? { startAssumedAt: sched.startAssumedAt } : {}), ...(est.t.restMin ? { restMin: Math.round(est.t.restMin) } : {}) },
          orderIds: est.order.map((s) => s.id),
        };
      }
      if (judged.verdict.unavailable && state.params.appLoop) {
        // The app's own loop is no reason to give up the estimate an open walk would have had while the router is down.
        const sched = scheduleFor(state.params, est.order, est.t);
        judged = {
          verdict: { ...makeVerdict([...limitRules(state.params, est.walkKm, est.walkMin, est.visitMin, true), ...sched.rules], est.walkKm, est.walkMin, est.visitMin), ...(sched.schedule ? { schedule: sched.schedule } : {}), ...(sched.startAssumedAt !== undefined ? { startAssumedAt: sched.startAssumedAt } : {}), ...(est.t.restMin ? { restMin: Math.round(est.t.restMin) } : {}) },
          orderIds: est.order.map((s) => s.id),
        };
      }
      if (judged.verdict.unavailable) {
        // No route: the clock, order and access rules still need an answer; they never read "met" without a route.
        const sched = scheduleFor(state.params, est.order, est.t);
        const gap = state.params.access ? (["no_steps", "max_grade", "surface"] as const).map((rule) => ({ rule, status: "not_checked" as const, dataGap: true as const, detail: "no route to check" })) : [];
        // The time and distance limits are still checked, on the estimate: no route is no reason to build past them.
        const rules = [...judged.verdict.rules.filter((r) => r.rule !== "time" && r.rule !== "max_walk"), ...limitRules(state.params, est.walkKm, est.walkMin, est.visitMin, true), ...sched.rules, ...gap];
        judged = { ...judged, verdict: { ...judged.verdict, rules, broken: rules.some((r) => r.status === "not_met"), ...(sched.schedule ? { schedule: sched.schedule } : {}), ...(sched.startAssumedAt !== undefined ? { startAssumedAt: sched.startAssumedAt } : {}), ...(est.t.restMin ? { restMin: Math.round(est.t.restMin) } : {}) } };
      }
      if (state.params.transit?.back && state.origin && !judged.verdict.unavailable && !judged.verdict.rules.some((r) => r.rule === "transit")) {
        const last = state.candidates.find((c) => c.id === judged.orderIds[judged.orderIds.length - 1]);
        if (last) judged = { ...judged, verdict: await withTransitBack(judged.verdict, last.coordinates, state.origin, state.params) };
      }
      // The app's own loop is never the reason for a refusal: when it breaks a rule, the same stops are checked without it.
      if (state.params.appLoop && judged.verdict.broken && !judged.verdict.unavailable && !state.appLoopTried) {
        const open: AssistantState = { ...state, appLoopTried: true };
        dropAppLoop(open);
        const run = await runTool(name, rawArgs, open, budget, loadWalks, placesGate, makeVariantFn);
        const out = JSON.parse(run.output) as { verdict?: { broken?: boolean; unavailable?: boolean } };
        if (!out.verdict?.unavailable && (name === "build_walk" ? Boolean(run.action) : out.verdict?.broken === false)) {
          return { ...run, state: { ...run.state, appLoopTried: true, appShape: { open: true } } };
        }
      }
      if (!cached) state.checks = rememberCheck(state, picked.map((c) => c.id), ordered, judged);
      if (name === "estimate_walk") {
        return { output: JSON.stringify({ walkKm: judged.verdict.walkKm, walkMin: judged.verdict.walkMin, ...(judged.verdict.climbMin !== undefined ? { climbMin: judged.verdict.climbMin } : {}), visitMin: judged.verdict.visitMin, totalMin: judged.verdict.totalMin, legs: est.legs.map((l, i) => { const at = judged.verdict.schedule?.find((x) => x.id === est.order[i]?.id)?.arrive; return at ? { ...l, arrive: at } : l; }), ...(est.wayBack ? { way_back: est.wayBack, legs_note: "legs and way_back are estimates; only walkKm is the checked distance of the whole walk" } : {}), ...(est.ignored.length ? { stop_plan_ignored: est.ignored } : {}), verdict: forModel(judged.verdict), ...(judged.alternatives?.length ? { alternatives: publicAlternatives(judged.alternatives) } : {}) }), state, offerDraft: routeOffer(judged, state) ?? null };
      }
      // The walker was not asked for limits (the prompt says: build, a missing limit means no limit, say what was assumed).
      // Refusing here made the model open the limits form unasked; ask_limits stays for when the walker wants to set them.
      if (!state.limitsSettled) state.limitsSettled = true;
      const never = buildRefusal(picked, state);
      if (never) return { output: JSON.stringify({ error: never }), state };
      // A walk this long is a wrong start point or a wrong place, not a request: say so instead of building it.
      const plausibleKm = Math.max(MAX_PLAUSIBLE_WALK_KM, state.params.maxWalkKm ?? 0, state.params.timeMinutes ? (state.params.timeMinutes / (state.params.paceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM)) : 0);
      if (judged.verdict.walkKm > plausibleKm) {
        return { output: JSON.stringify({ error: `this walk is ${Math.round(judged.verdict.walkKm)} km: too long to walk. Check the start point (${coarseCoords(state.origin)}) and the places, and tell the walker.`, verdict: judged.verdict }), state };
      }
      // The rules are enforced here, not in the prompt: build exactly the order that was checked, and only when no rule is broken.
      if (judged.verdict.broken) {
        const onlyLimits = judged.verdict.rules.every((r) => r.status !== "not_met" || r.rule === "time" || r.rule === "max_walk");
        return { output: JSON.stringify({ error: onlyLimits ? "does not fit" : "route breaks the walker's rules", verdict: judged.verdict, ...(judged.alternatives?.length ? { alternatives: publicAlternatives(judged.alternatives) } : {}) }), state, offerDraft: routeOffer(judged, state) ?? null };
      }
      builtVerdict = judged.verdict;
      // The map must show the route that was checked, not a second one the planner computes.
      if (needsRouteCheck(state.params)) {
        if (!judged.geometry) {
          const again = await routeAndJudge(state.origin, judged.orderIds.map((id) => state.candidates.find((c) => c.id === id)).filter((c): c is Candidate => Boolean(c)), state.params, [], { alternatives: false, orderSearch: false, budget, loopHome: state.loopHome });
          if (again.verdict.broken) return { output: JSON.stringify({ error: "route breaks the walker's rules", verdict: again.verdict }), state };
          if (!again.verdict.unavailable) {
            judged.geometry = again.geometry;
            builtVerdict = again.verdict;
          }
        }
      }
      // Whenever there is a checked line, the map gets that line.
      if (judged.geometry && !judged.verdict.unavailable) builtGeometry = judged.geometry;
      notChecked = judged.verdict.rules.filter((r) => r.status === "not_checked" || r.status === "partial");
      // The default loop's one line: how much street it repeats (nothing when it is clean).
      state.appShape = state.params.appLoop && builtVerdict ? { repeatKm: builtVerdict.rules.find((r) => r.soft)?.value } : undefined;
      args.stop_ids = judged.orderIds;
      args.ordered = true;
    }

    if (name === "build_walk") {
      const ids = Array.isArray(args.stop_ids) ? args.stop_ids.filter((x): x is string => typeof x === "string") : [];
      const stops = ids
        .map((id) => state.candidates.find((c) => c.id === id))
        .filter((c): c is Candidate => Boolean(c));
      if (stops.length === 0) return { output: JSON.stringify({ error: "no valid stop ids" }), state };
      const origin = state.origin;
      if (!origin) return { output: JSON.stringify({ error: "no start point yet: ask where they are" }), state };
      state.chosen = stops.map((s) => s.id);
      return {
        output: JSON.stringify({ built: true, building: stops.map((s) => s.name), ...(builtVerdict ? { verdict: builtVerdict } : {}), ...(notChecked.length ? { not_checked: notChecked } : {}) }),
        state,
        action: { type: "build", origin, params: state.params, stops, ...(args.ordered === true ? { ordered: true } : {}), ...(builtGeometry ? { geometry: builtGeometry } : {}), ...(builtVerdict?.restMin ? { restMin: builtVerdict.restMin } : {}), ...(state.timeSetThisTurn ? { timeStated: true } : {}), ...(state.paceSetThisTurn ? { paceStated: true } : {}), ...(state.endSetThisTurn ? { endStated: true } : {}), ...(state.exclude?.categories.length ? { excludedCategories: state.exclude.categories } : {}) },
      };
    }
  } catch (err) {
    console.error(`[assistant] tool ${name} failed:`, redactForLog(err));
    return { output: JSON.stringify({ error: "lookup failed, try again or say so" }), state };
  }
  return { output: JSON.stringify({ error: "unknown tool" }), state };
}
