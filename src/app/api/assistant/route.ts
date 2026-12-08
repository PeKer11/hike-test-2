import { DEFAULT_CHAT_CHOICE, effortForTurn, FALLBACK_LINE, isDefaultChoice, modelFor, parseChatChoice, turnSetup, type TurnSetup } from "@/lib/assistant/model-choice";
import { resolveLlmConfig } from "@/lib/llm/config";
import { activeFocus, ALLOW_OTHERS, asksOutside, FOCUS_SAVED_LINE, focusFromPrimary, focusFromText, isAllowOthers, memorySignature, type WalkFocus } from "@/lib/assistant/focus";
import { THEME_KINDS, themeFromText } from "@/lib/assistant/theme";
import { readFocusMemory, saveFocusMemory } from "@/lib/preferences/attraction-focus";
import { exploreNote } from "@/lib/assistant/prompt";
import { NextResponse } from "next/server";

import { bothGates, createPlacesGate, createProjectPlacesGate, placesDailyCap } from "@/lib/api/places-quota";
import { assistantRateLimiter, assistantUserRateLimiter, callerKey, rateLimitedResponse } from "@/lib/api/rate-limit";
import {
  capHistory,
  KEEP_RECENT,
  SUMMARIZE_AFTER,
  summarizeConversation,
} from "@/lib/assistant/summary";
import { accessAllowed, accessSource } from "@/lib/walk/access-words";
import { defaultParams, parseDefaults, tasteNote } from "@/lib/assistant/defaults";
import { tzOffsetMin } from "@/lib/walk/clock";
import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { asState, parseOrigin } from "@/lib/assistant/stored-state";
import { currentWalkNote, parseCurrentWalk, seedCurrentWalk, seedWalkingParams } from "@/lib/assistant/current-walk";
import { getPreferredCategoryWeights, getProfileDefaults } from "@/lib/preferences/preference-store";
import { runAssistantTurn, TurnCancelledError, type TurnMessage, type TurnResult } from "@/lib/assistant/turn";
import { isHandoff, isOfferTap, runOfferTurn } from "@/lib/assistant/offer-turn";
import { OFFER_TAP_SAME_START_M } from "@/lib/assistant/offers";
import { dropAppLoop } from "@/lib/assistant/default-shape";
import { haversineDistance } from "@/lib/utils/geo";
import { isShapeMessage, runShapeTurn } from "@/lib/assistant/shape-turn";
import { noRetraceFromText, planningBudgetFromText, planningExclusionsFromText, routeShapeFromText } from "@/lib/walk/chat/constraints";
import { loadHistoryDigest } from "@/lib/history/digest-load";
import { buildMemoryNote } from "@/lib/preferences/memory-note";
import { runMeteredTurn } from "@/lib/llm/llm-client";
import { coarseCoords } from "@/lib/llm/sanitize";
import { defaultTurnLock, TurnBusyError } from "@/lib/llm/turn-lock";
import { LlmBudgetExceededError } from "@/lib/llm/types";
import { redactForLog } from "@/lib/utils/redact";
import { placesNote } from "@/lib/assistant/places-note";
import { listPlaces } from "@/lib/places/saved-places";
import type { MakeVariantFn } from "@/lib/assistant/tools";
import { getWalkById, insertWalk } from "@/lib/walks/saved-walks";
import { orsRouteFn } from "@/lib/walks/variant-route";
import { makeVariant } from "@/lib/walks/variants";
import { createClient } from "@/lib/supabase/server";
import { listMyWalks } from "@/lib/walks/saved-walks";

/** A turn may run up to 75s plus the summary; the platform default can cut it off first. */
export const maxDuration = 120;

/** How long one turn holds the walker's lock. */
const TURN_LOCK_TTL_MS = 150_000;
const MAX_MESSAGE_CHARS = 1000;
/** Chats kept per walker; the oldest is deleted when a new one starts. */
const MAX_CHATS = 5;
const MAX_STORED_MESSAGES = 400;

interface AssistantRequest {
  chatId?: unknown;
  message?: unknown;
  /** Where the walker is now (GPS or map pin); only used while no start is set. */
  origin?: unknown;
  /** The start is the walker's own GPS position, re-read just before sending ("My location"). */
  originHere?: unknown;
  limits?: unknown;
  /** The main attraction type the app's button picked (ids); `[]` removes it. */
  primary?: unknown;
  /** The walker removed the stroller / wheelchair pill. */
  clearAccess?: unknown;
  /** Names of saved places the walker queued for this walk. */
  queued?: unknown;
  /** True while a walk is in progress: origin is the walker's live position and replaces the chat's start. */
  walking?: unknown;
  defaults?: unknown;
  /** The walker's model choice ("regular" | "advanced") and thinking depth ("auto" | "fast" | "deep" | "deepest"); anything else is the default. */
  model?: unknown;
  depth?: unknown;
  /** Screenshots/photos the walker attached, as data URLs. Seen by the model only, never stored. */
  images?: unknown;
  /** The walker's own words asked to discover (surprise me, what is around, ideas). */
  explore?: unknown;
  /** The walker's IANA time zone, for every clock rule. */
  timeZone?: unknown;
  /** The message is the words of a tapped chip (or the limits box), not typed by the walker: it sets no rules. */
  chip?: unknown;
  /** The walk on the map right now (plan, saved preview or live walk), so "extend" knows what to extend. */
  current?: unknown;
}

const MAX_IMAGES = 5;

/** The walker queued these saved places for this walk: they are stops they chose, not suggestions. */
function queuedNote(value: unknown): string {
  if (!Array.isArray(value)) return "";
  const names = value
    .map((v) => {
      if (typeof v === "string") return v;
      if (typeof v !== "object" || v === null) return "";
      const { name, coordinates: c } = v as { name?: unknown; coordinates?: { lat?: unknown; lng?: unknown } };
      if (typeof name !== "string") return "";
      const at = typeof c?.lat === "number" && typeof c?.lng === "number" ? ` (exact spot ${coarseCoords({ lat: c.lat, lng: c.lng }, 3)})` : "";
      return name + at;
    })
    .map((v) => v.replace(/[\r\n;]+/g, " ").trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 8);
  return names.length
    ? `\nThe walker already queued these saved places as stops for this walk: ${names.join("; ")}. Look each up with search_place and include it in the proposed stops without asking again. When a search returns several similar places (a theatre, a square, an archive), pick the one closest to the exact spot given, not the best-known one.`
    : "";
}
const MAX_IMAGE_CHARS = 1_500_000;
const IMAGE_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function parseImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string" && v.length <= MAX_IMAGE_CHARS && IMAGE_URL.test(v))
    .slice(0, MAX_IMAGES);
}

/**
 * One walker message in a persisted chat. The model only sees the stored
 * summary plus the recent messages; the chat, its messages and the working
 * state (places found, limits) are stored under the walker's own RLS session.
 */
/** The make_variant tool's backend: read the walk (own or a friend's shared one), route the variant, save it as a new walk. */
function variantMaker(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): MakeVariantFn {
  return async (walkId, request) => {
    const walk = await getWalkById(supabase, walkId);
    if (!walk) return { error: "no such saved walk: call recall_walks first" };
    const outcome = await makeVariant(walk, request, orsRouteFn);
    if (!outcome.ok) return { error: outcome.error, ...(outcome.needsAi ? { needsAi: true } : {}) };
    const { ascentM, ...draft } = outcome.draft;
    const id = await insertWalk(supabase, userId, draft);
    if (!id) return { error: "could not save the variant: tell the walker" };
    return { ok: true, saved_walk_id: id, title: draft.title, totalMin: draft.totalMin, km: Math.round((draft.distanceM ?? 0) / 100) / 10, ascentM, note: "saved as a new walk in My walks; the original is unchanged" };
  };
}

export async function POST(request: Request): Promise<NextResponse> {
  const verdict = assistantRateLimiter.check(callerKey(request));
  if (!verdict.allowed) return rateLimitedResponse(verdict);

  let body: AssistantRequest;
  try {
    body = (await request.json()) as AssistantRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const images = parseImages(body.images);
  const typed = typeof body.message === "string" ? body.message.trim() : "";
  const message = typed || (images.length ? "(attached image)" : "");
  if (message.length < 1 || message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: "message must be 1-1000 characters." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to chat with the assistant.", code: "signin" }, { status: 401 });
  }
  const userVerdict = assistantUserRateLimiter.check(`user:${user.id}`);
  if (!userVerdict.allowed) return rateLimitedResponse(userVerdict);

  // Load or create the chat.
  let chatId = typeof body.chatId === "string" ? body.chatId : null;
  let summary: string | null = null;
  let summarizedCount = 0;
  let state: AssistantState = { ...EMPTY_STATE };
  let history: TurnMessage[] = [];
  let totalMessages = 0;

  if (chatId) {
    const { data: chat } = await supabase
      .from("assistant_chats")
      .select("summary, summarized_count, state")
      .eq("id", chatId)
      .maybeSingle();
    if (!chat) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
    summary = chat.summary;
    summarizedCount = chat.summarized_count;
    state = asState(chat.state);
    const { data: rows } = await supabase
      .from("assistant_messages")
      .select("role, content")
      .eq("chat_id", chatId)
      .order("created_at", { ascending: true })
      .limit(MAX_STORED_MESSAGES);
    const all = (rows ?? []) as TurnMessage[];
    totalMessages = all.length;
    // The count is the walker's own row: keep it inside the real messages, and cap what goes to the model.
    const from = Math.min(Math.max(0, Math.trunc(summarizedCount) || 0), all.length);
    history = capHistory(all.slice(from), 16, 12_000);
  }

  // The gear-menu defaults seed a NEW chat's limits; the learned pace backs them up.
  const defaults = parseDefaults(body.defaults);
  if (!body.chatId) {
    state = { ...state, params: { ...defaultParams(defaults), ...state.params } };
  }
  let firstFocusSave = false;
  const [learned, profile, focusMemory] = await Promise.all([
    getPreferredCategoryWeights(supabase, user.id).catch(() => new Map()),
    getProfileDefaults(supabase, user.id).catch(() => null),
    readFocusMemory(supabase, user.id),
  ]);
  // Mid-walk, a pace in the params must be one the walker stated (the client reads it as an explicit change), not the profile's.
  if (!state.params.paceMinPerKm && profile?.walkingPaceMinPerKm && body.walking !== true) {
    state = { ...state, params: { ...state.params, paceMinPerKm: profile.walkingPaceMinPerKm } };
  }
  const taste = tasteNote(defaults, learned);
  // Facts and places already walked, from earlier chats: a default this chat overrides (R6-4).
  const [memory, historyNote] = await Promise.all([buildMemoryNote(supabase, user.id, new Date()), loadHistoryDigest(supabase, user.id)]);
  const savedPlaces = await listPlaces(supabase, user.id).catch(() => []);
  const currentWalk = parseCurrentWalk(body.current);
  if (currentWalk) state = seedWalkingParams(seedCurrentWalk(state, currentWalk), currentWalk);
  const memoryNote =
    memory.note +
    placesNote(savedPlaces) +
    queuedNote(body.queued) +
    currentWalkNote(state) +
    exploreNote(body.explore === true) +
    (body.originHere === true && body.walking !== true && currentWalk?.source !== "saved" && parseOrigin(body.origin) ? "\nThe start point is the walker's own position, read from their phone just now: \"from here\" or \"from where I am\" means this start. Never ask them to turn on location." : "") +
    (body.walking === true ? "\nThe walker is in the middle of a walk, at the start point given. Plan from here, and never propose places they already passed. The stops of the walk on the map are the ones still ahead: keep them and their order. When the walker changes pace or time (\"I walk 2 km/h\"), call set_walk_params, estimate_walk and build_walk with those same stops. Add stops only when they ask for more (extend, longer, more time, another stop)." : "");
  // Places they already walked to (marked visited in Saved places) are not offered again.
  const visitedSaved = savedPlaces.filter((p) => p.visitedAt);
  state = {
    ...state,
    knownFacts: memory.facts,
    avoid: {
      placeIds: [...new Set([...visitedSaved.filter((p) => p.source === "google").map((p) => p.placeRef), ...memory.avoidPlaceIds])],
      spots: [...visitedSaved.flatMap((p) => (p.coordinates ? [p.coordinates] : [])), ...memory.avoidSpots],
    },
  };
  if (typeof body.timeZone === "string" && tzOffsetMin(body.timeZone, Date.now()) !== null) state = { ...state, params: { ...state.params, timeZone: body.timeZone } };
  const origin = parseOrigin(body.origin);
  // Mid-walk the walker has moved: plan from here, not from where the chat first started.
  // The client always sends the start it shows (and mirrors any start the model sets), so the last explicit pick wins.
  if (origin) state = { ...state, origin };
  // A tap on one of the app's own chips builds from the start the chip was checked from: a phone's GPS wandering a few
  // metres must not turn it into a different route. Only a walker who really moved (far) plans from where they are.
  if (origin && state.offer && images.length === 0 && isOfferTap(state, typed) && haversineDistance(state.offer.origin, origin) <= OFFER_TAP_SAME_START_M) state = { ...state, origin: state.offer.origin };
  // A saved walk opened on the map is extended from its own start (a live walk keeps the walker's position).
  if (currentWalk?.source === "saved" && body.walking !== true) state = { ...state, origin: currentWalk.start };
  // Mid-walk `origin` is where the walker stands: a loop closes where the walk began.
  state = { ...state, loopHome: body.walking === true && currentWalk?.source === "walking" ? currentWalk.start : undefined };
  // Answers from the tap-to-choose limits boxes: null / missing = no limit.
  if (typeof body.limits === "object" && body.limits !== null) {
    const l = body.limits as Record<string, unknown>;
    const pick = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 10000 ? v : undefined);
    // "Back to start" in the limits box is a loop, and a loop walks no street twice (as set_walk_params does).
    // The box answers where the walk ends: a loop picked there is the walker's own; anything else ends the app's default.
    if (state.params.appLoop) {
      state = { ...state };
      if (l.endDistanceKm === 0) state.params = { ...state.params, appLoop: undefined };
      else dropAppLoop(state);
    }
    const newLoop = l.endDistanceKm === 0 && state.params.endDistanceKm !== 0 && state.params.noRepeat === undefined;
    if (newLoop) state = { ...state, noRepeatFromLoop: true, params: { ...state.params, noRepeat: true } };
    state = {
      ...state,
      limitsSettled: true,
      params: {
        ...state.params,
        timeMinutes: pick(l.timeMinutes),
        radiusKm: pick(l.radiusKm),
        // 0 = "back to start", a real answer, so it must survive the pick.
        endDistanceKm: l.endDistanceKm === 0 ? 0 : pick(l.endDistanceKm),
        maxWalkKm: pick(l.maxWalkKm),
        ...(pick(l.paceMinPerKm) ? { paceMinPerKm: pick(l.paceMinPerKm) } : {}),
      },
    };
  }
  history = [...history, { role: "user", content: message, ...(images.length ? { images } : {}) }];

  // "Make it circular" alone, on stops already chosen, is re-routed by the server: no model call, nothing billed.
  // It changes the chat's state like any turn, so it holds the same one-turn-at-a-time lock until that is saved.
  const lockKey = `assistant:${user.id}`;
  let shapeLock: string | null = null;
  const unlockShape = async () => {
    const token = shapeLock;
    shapeLock = null;
    if (token) await defaultTurnLock().release(lockKey, token).catch(() => undefined);
  };
  let shapeTurn: TurnResult | null = null;
  /** Server words for this turn's model call: trusted, so they carry no place names or walker text. */
  let handoffNote = "";
  let accessNote = "";
  // The pill's ✕: stroller / wheelchair routing is off for this chat.
  if (body.clearAccess === true && state.params.access) {
    const { access: _off, ...params } = state.params;
    state = { ...state, params, accessOff: true };
    accessNote = "\nThe walker turned the stroller / wheelchair mode off: do not set it again unless they ask for it in this message or later.";
  }
  state = { ...state, accessAllowed: accessAllowed(history.slice(0, -1), typed, state.accessOff === true) };
  const offerTap = images.length === 0 && isOfferTap(state, typed);
  if (offerTap || (images.length === 0 && isShapeMessage(typed))) {
    // The same hold as a model turn's (it routes several times, and the same Stop reaches it).
    shapeLock = await defaultTurnLock().acquire(lockKey, TURN_LOCK_TTL_MS);
    if (!shapeLock) return NextResponse.json({ code: "busy", error: "Still working on your last message." }, { status: 409 });
    const answered = await (offerTap ? runOfferTurn({ state, message: typed }) : runShapeTurn({ state, message: typed, walking: body.walking === true })).catch((err) => {
      console.error("[assistant] shape turn failed:", redactForLog(err));
      return null;
    });
    if (answered && isHandoff(answered)) {
      // The tapped option could not be built and had nothing to offer instead: the model plans again.
      state = answered.handoff.state;
      handoffNote = answered.handoff.note;
    } else shapeTurn = answered;
    if (request.signal.aborted || (await defaultTurnLock().isCancelled(lockKey).catch(() => false))) {
      await unlockShape();
      return NextResponse.json({ error: "cancelled" }, { status: 499 });
    }
    // Not answered here after all: the model's turn takes the lock itself.
    if (!shapeTurn) await unlockShape();
  }
  // The words of a tapped option are the app's own: they set no rules.
  const walkerWords = handoffNote ? "" : typed;
  // A loop said together with something else: the words set it before the model runs, and the model is told not to undo it.
  // Mid-walk "back to where I started" is heading back, not a loop.
  const shape = routeShapeFromText(walkerWords, { walking: body.walking === true });
  let shapeNote = "";
  if (!shapeTurn && images.length === 0 && shape.loop === true && !state.params.order?.endAt && !state.params.transit?.back) {
    const implied = state.params.endDistanceKm !== 0 && state.params.noRepeat === undefined;
    const said = noRetraceFromText(typed);
    state = {
      ...state,
      endSetThisTurn: true,
      ...(said ? { noRepeatFromLoop: undefined } : implied ? { noRepeatFromLoop: true } : {}),
      // The walker's own loop: strict, whatever the app's default was, and "not a loop" no longer holds.
      params: { ...state.params, endDistanceKm: 0, appLoop: undefined, noLoop: undefined, ...(implied || said ? { noRepeat: true } : {}) },
    };
    shapeNote = `\nSet from the walker's words this turn: loop${state.params.noRepeat ? ", no street twice" : ""}. Do not clear them.`;
  } else if (!shapeTurn && images.length === 0 && shape.loop !== true && shape.noRepeat) {
    // "No street twice" alone says nothing about where the walk ends.
    state = { ...state, noRepeatFromLoop: undefined, params: { ...state.params, noRepeat: true, appLoop: undefined } };
    shapeNote = "\nSet from the walker's words this turn: no street twice. Do not clear it.";
  }
  // "Not a loop" / one way: the app's default loop (and a loop asked for earlier) goes, and stays off for this chat.
  if (!shapeTurn && images.length === 0 && body.walking !== true && shape.loop === false) {
    state = { ...state, params: { ...state.params, noLoop: true } };
    if (state.params.endDistanceKm === 0) {
      const { endDistanceKm: _end, appLoop: _app, ...params } = state.params;
      if (state.noRepeatFromLoop) delete params.noRepeat;
      state = { ...state, noRepeatFromLoop: undefined, params };
    }
    shapeNote += "\nSet from the walker's words this turn: not a loop. Do not set a loop again unless they ask for one.";
  }

  // The time limit and the kinds of place the walker does not want, read from the typed words (the model may forget to
  // call set_walk_params, and an unset time plans with the 8-hour maximum). A later time replaces an earlier one; a
  // tapped chip or the limits box sets nothing. Before the walk only: mid-walk the walk's own plan ops read them.
  if (!shapeTurn && images.length === 0 && body.walking !== true && body.chip !== true) {
    const minutes = planningBudgetFromText(walkerWords);
    const kinds = planningExclusionsFromText(walkerWords);
    const said: string[] = [];
    if (minutes !== null) {
      state = { ...state, limitsSettled: true, timeSetThisTurn: true, params: { ...state.params, timeMinutes: minutes } };
      said.push(`time limit ${minutes} min`);
    }
    if (kinds.length) {
      state = {
        ...state,
        excludeSetThisTurn: true,
        exclude: { categories: [...new Set([...(state.exclude?.categories ?? []), ...kinds])].slice(0, 10), placeIds: state.exclude?.placeIds ?? [] },
      };
      said.push(`no ${kinds.join(", ")}`);
    }
    if (said.length) shapeNote += `\nSet from the walker's words this turn: ${said.join("; ")}. Keep these, unless the words clearly meant something else (how near a place is, how long a stop lasts, a clock time): then set the right value with set_walk_params.`;
  }

  // The attraction types that lead the walk are a rule the server enforces. In order: the buttons tapped now (they also
  // replace what is remembered), the walker's typed words (this chat only), the chat's own earlier choice, and for a
  // chat with none, the remembered types.
  let focusNote = "";
  if (!shapeTurn && body.walking !== true) {
    const tapped = focusFromPrimary(body.primary);
    const typedFocus = tapped === undefined && images.length === 0 ? focusFromText(walkerWords) : null;
    const before = state.params.focus;
    if (tapped === null || typedFocus === "off") {
      const { theme: _theme, ...params } = state.params;
      state = { ...state, themeGap: undefined, params: { ...params, focus: { types: [], strict: false, from: "chip", off: true } } };
      focusNote = "\nThe walker removed the main attraction types: do not set a theme again unless they ask for one in words.";
    } else {
      let next: WalkFocus | undefined;
      let theme = state.params.theme;
      if (tapped) {
        next = { types: tapped, strict: focusMemory.strict && !asksOutside(walkerWords, tapped), from: "chip", seen: memorySignature(tapped, focusMemory.strict) };
        theme = themeFromText(walkerWords) ?? undefined;
        if (focusMemory.available && (await saveFocusMemory(supabase, user.id, { types: tapped })) && !focusMemory.types.length) firstFocusSave = true;
      } else if (typedFocus) {
        next = { types: typedFocus.types, strict: typedFocus.strict, from: "words" };
        theme = typedFocus.theme;
      } else if (activeFocus(state.params)) {
        let current = activeFocus(state.params)!;
        const signature = memorySignature(focusMemory.types, focusMemory.strict);
        // The preferences were changed since this chat took its types: the new choice applies. Typed words stay.
        const changed = focusMemory.available && current.from !== "words" && current.seen !== undefined && current.seen !== signature;
        if (changed) current = { types: focusMemory.types, strict: focusMemory.strict, from: "memory", seen: signature };
        if (changed && !current.types.length) {
          const { theme: _theme, focus: _focus, ...params } = state.params;
          state = { ...state, themeGap: undefined, params };
        } else {
          // Asked for another kind of place as well: the chosen types still lead, no longer alone.
          next = current.strict && (isAllowOthers(walkerWords) || asksOutside(walkerWords, current.types)) ? { ...current, strict: false } : current;
        }
      } else if (!before && focusMemory.types.length) {
        next = { types: focusMemory.types, strict: focusMemory.strict && !asksOutside(walkerWords, focusMemory.types), from: "memory", seen: memorySignature(focusMemory.types, focusMemory.strict) };
      }
      if (next) {
        const food = next.types.includes("food_markets");
        const { theme: _theme, ...params } = state.params;
        state = {
          ...state,
          otherAsked: asksOutside(walkerWords, next.types),
          params: { ...params, focus: next, ...(food ? { theme: { kinds: theme?.kinds ?? [...THEME_KINDS], only: next.strict } } : {}) },
        };
        focusNote = `\nThe walk's main attraction types are set (${next.strict ? "only these" : "preferred: at least two of every three stops"}): ${next.types.join(", ")}. Call find_theme_places, then find_clean_walk. Do not clear them.`;
      }
    }
  }

  // The walker's choices count only when the chat runs on Anthropic; otherwise the defaults (today's request) apply.
  const primaryProvider = resolveLlmConfig(3).primary.provider;
  const wanted = turnSetup(parseChatChoice(body.model, body.depth), primaryProvider);
  let used: TurnSetup = wanted;
  let modelCalled = false;
  const owners = (process.env.LLM_OWNER_USER_IDS ?? "").split(",").map((o) => o.trim());
  // Each walker's own daily gate, and the whole app's on top of it.
  const places = bothGates(
    createPlacesGate({ key: `places:user:${user.id}`, dailyCap: placesDailyCap("free", owners.includes(user.id)), perTurnCap: 8 }),
    createProjectPlacesGate(8),
  );

  try {
    const meter = (setup: TurnSetup) => runMeteredTurn(
      { userId: user.id, ip: callerKey(request) },
      3,
      async (baseChoice, baseEffort) => {
        modelCalled = true;
        const choice = modelFor(setup, baseChoice);
        const effort = effortForTurn(setup.depth, { provider: baseChoice.provider, resolved: baseEffort, message, state });
        // Stop reaches this turn even when the browser's disconnect does not: the cancel endpoint flags the lock, and we poll it.
        const stop = new AbortController();
        const watch = setInterval(() => {
          void defaultTurnLock().isCancelled(`assistant:${user.id}`).then((c) => c && stop.abort()).catch(() => undefined);
        }, 1500);
        try {
        const turn = await runAssistantTurn({ summary, history, state, choice, effort, maxOutputTokens: setup.maxOutputTokens, timeoutMs: setup.timeoutMs, tasteNote: taste, memoryNote, historyNote, turnNote: shapeNote + focusNote + handoffNote + accessNote, cancel: AbortSignal.any([request.signal, stop.signal]), loadWalks: () => listMyWalks(supabase, user.id, 50), makeVariantFn: variantMaker(supabase, user.id), costCeilingMicros: setup.ceilingMicros, places });
        let billed = turn.billedMicros;
        let newSummary = summary;
        let newSummarized = summarizedCount;
        const unsummarized = history.length + 1;
        if (unsummarized >= SUMMARIZE_AFTER) {
          const fold = [...history, { role: "assistant" as const, content: turn.reply }];
          const old = fold.slice(0, fold.length - KEEP_RECENT);
          try {
            const s = await summarizeConversation(summary, old, baseChoice, baseEffort);
            billed += s.billedMicros;
            if (s.summary) {
              newSummary = s.summary;
              newSummarized = summarizedCount + old.length;
            }
          } catch {
            // Keep the old summary; try again next turn.
          }
        }
        return { value: { turn, newSummary, newSummarized }, billedMicros: billed };
        } finally {
          clearInterval(watch);
        }
      },
      {},
      // The turn's worst case (plus the summarizer) is held up front; one turn at a time per walker.
      { reserveMicros: setup.ceilingMicros + 30_000, lockKey: `assistant:${user.id}`, lockTtlMs: TURN_LOCK_TTL_MS },
    );
    // A refused reservation (before any model call) is answered once on the regular model; a cap is never raised.
    const metered = async () => {
      try {
        return await meter(wanted);
      } catch (err) {
        if (!(err instanceof LlmBudgetExceededError) || modelCalled || isDefaultChoice(wanted)) throw err;
        used = turnSetup(DEFAULT_CHAT_CHOICE, primaryProvider);
        return meter(used);
      }
    };
    const result = shapeTurn ? { turn: shapeTurn, newSummary: summary, newSummarized: summarizedCount } : await metered();
    const downgraded = used !== wanted;
    console.info(`[assistant] tier model=${used.model} depth=${used.depth}${downgraded ? " fallback=regular" : ""}`);

    // The walker undid the send: nothing is saved.
    if (request.signal.aborted) return NextResponse.json({ error: "cancelled" }, { status: 499 });

    // Nothing is remembered here: a proposal goes back as a card, and only the walker's tap saves it (POST /api/memory).

    // A new chat is created only once the turn succeeded, so a failed or undone first message leaves no orphan chat and prunes nothing.
    if (!chatId) {
      const { data: created, error } = await supabase
        .from("assistant_chats")
        .insert({ user_id: user.id, title: message.slice(0, 60) })
        .select("id")
        .single();
      if (error || !created) {
        return NextResponse.json({ error: "Could not start the chat." }, { status: 500 });
      }
      chatId = created.id as string;
      // Only the newest MAX_CHATS chats are kept; older ones (and their messages,
      // by cascade) are deleted. TODO: a paid tier with a higher limit.
      const { data: stale } = await supabase
        .from("assistant_chats")
        .select("id")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })
        .range(MAX_CHATS, MAX_CHATS + 50);
      if (stale && stale.length > 0) {
        await supabase.from("assistant_chats").delete().in("id", stale.map((c) => c.id as string));
      }
    }

    const hebrewReply = /[\u0590-\u05FF]/.test(message);
    const reply = [result.turn.reply || "…", downgraded ? FALLBACK_LINE[wanted.model === "advanced" ? "advanced" : "deepest"][hebrewReply ? "he" : "en"] : "", firstFocusSave ? FOCUS_SAVED_LINE[hebrewReply ? "he" : "en"] : ""].filter(Boolean).join("\n\n");
    // "Only my types" left the walk short: one tap lets other kinds in for this chat.
    const leftShort = Boolean(result.turn.state.focusShort && activeFocus(result.turn.state.params)?.strict);
    const choices = leftShort ? [...(result.turn.choices ?? []), ALLOW_OTHERS[hebrewReply ? "he" : "en"]] : (result.turn.choices ?? null);
    // Per-turn values: rebuilt every message, never stored or sent back.
    // Where a stroller / wheelchair mode came from, kept while the mode stays the same.
    const access = result.turn.state.params.access;
    result.turn.state = {
      ...result.turn.state,
      accessFrom: !access
        ? undefined
        : state.accessFrom && state.params.access === access
          ? state.accessFrom
          : accessSource(access, [...history.filter((m) => m.role === "user").map((m) => m.content), summary ?? ""], memory.facts),
    };
    const { knownFacts: _facts, loopHome: _home, appShape: _appShape, appLoopTried: _appTried, checks: _checks, lastOffer: _lastOffer, appSets: _appSets, otherAsked: _otherAsked, focusShort: _focusShort, accessAllowed: _accessAllowed, ...turnState } = result.turn.state;
    await supabase.from("assistant_messages").insert([
      { chat_id: chatId, user_id: user.id, role: "user", content: message },
      { chat_id: chatId, user_id: user.id, role: "assistant", content: reply },
    ]);
    await supabase
      .from("assistant_chats")
      .update({
        state: turnState,
        summary: result.newSummary,
        summarized_count: result.newSummarized,
        updated_at: new Date().toISOString(),
      })
      .eq("id", chatId);
    void totalMessages;

    return NextResponse.json({
      chatId,
      reply,
      state: turnState,
      action: result.turn.action ?? null,
      askLimits: result.turn.askLimits ?? false,
      choices,
      ...(result.turn.proposedMemory?.length && images.length === 0 ? { proposedMemory: result.turn.proposedMemory } : {}),
      paceKnown: Boolean(turnState.params.paceMinPerKm),
    });
  } catch (error) {
    if (error instanceof TurnBusyError) {
      return NextResponse.json({ code: "busy", error: "Still working on your last message." }, { status: 409 });
    }
    if (error instanceof TurnCancelledError) return NextResponse.json({ error: "cancelled" }, { status: 499 });
    if (error instanceof LlmBudgetExceededError) {
      console.warn("[assistant] budget refused:", error.reason);
      return NextResponse.json(
        { code: "budget", error: "The assistant is resting for today. Try again tomorrow." },
        { status: 429 },
      );
    }
    console.error("[assistant] turn failed:", redactForLog(error));
    return NextResponse.json({ code: "llm_unavailable", error: "The assistant could not answer. Try again." }, { status: 502 });
  } finally {
    await unlockShape();
  }
}
