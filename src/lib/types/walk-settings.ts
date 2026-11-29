import type { CalloutLevel } from "@/lib/types/discovery";

/**
 * What the app is allowed to do when the walker's pace has drifted far enough
 * from the plan to matter.
 *
 *   auto — rebuild the route silently, which is what the old single
 *          `paceCheckEnabled` flag did in both directions.
 *   ask  — raise the question and wait. Nothing is rebuilt without an answer.
 *   off  — say nothing. The walker keeps the route they started on.
 */
export type PaceResponseMode = "auto" | "ask" | "off";

export const PACE_RESPONSE_MODES: readonly PaceResponseMode[] = [
  "auto",
  "ask",
  "off",
];

/**
 * An alias, not a second type: going off route offers the walker exactly the
 * same three answers as pace drift, and a parallel union would only invite the
 * two to drift apart. The name is here so the field below reads as what it is.
 */
export type DeviationResponseMode = PaceResponseMode;

export type StopSuggestionMode = "propose" | "ask";

/**
 * What "Best route from here" does with the walker's stop order: `ask` raises a
 * small question each time, `keep` sends the stops as ordered, `reorder` lets the
 * planner re-order them for the shortest route.
 */
export type RouteOrderMode = "ask" | "keep" | "reorder";

export function toRouteOrderMode(value: unknown): RouteOrderMode {
  return value === "keep" || value === "reorder" ? value : "ask";
}

export interface WalkSettings {
  /**
   * Walking faster than planned and walking slower than planned are separate
   * settings because they are separate situations: running late is a problem
   * to be fixed, while being ahead is spare time the walker may simply want to
   * keep. Wanting a silent rebuild for one and silence for the other is an
   * ordinary preference, and a single flag could not express it.
   */
  fastPaceMode: PaceResponseMode;
  slowPaceMode: PaceResponseMode;
  /**
   * What to do when the walker has left the planned route far enough, and for
   * long enough, that they are not coming straight back to it.
   *
   * Defaults to `ask` where the pace modes default to `off`, and the two
   * defaults disagree for a reason. Drifting off the planned pace is usually
   * just how someone wants to walk that day — there is nothing wrong to fix.
   * Being 50 m off the route for half a minute might mean they are lost, which
   * is worth raising. It might equally mean they ducked into a shop, which is
   * why it is not worth rebuilding over without an answer.
   */
  deviationMode: DeviationResponseMode;
  /**
   * For `deviationMode: "ask"` only: if the walker never answers the banner,
   * whether silence can still mean something other than "leave the route
   * alone" — specifically, that they kept walking steadily in one direction
   * for the whole question window, and the walk should be rebuilt around
   * where they're actually going rather than left stale or redrawn from
   * scratch.
   *
   * Off by default, same reasoning as the speed-up offer below it: this is an
   * automatic action taken on the walker's behalf from an absence of input,
   * not a response to one, and `autoResumeAfterRebuild` defaulting to `true`
   * means it can tear down tracking and hand back a different route with
   * nobody having said yes to anything. A conjunction this specific (sustained
   * off-route, sustained heading, no answer) is hard to trigger by accident —
   * but "hard to trigger by accident" is not the same promise as "the walker
   * asked for this," and only the walker gets to make that call.
   */
  continueHeadingOnSilence: boolean;
  /**
   * After a mid-walk rebuild, whether live GPS tracking picks straight up on
   * the new route or the walker is handed the plan to start themselves.
   * Separate from the modes above because it answers a different question: those
   * decide whether the route changes at all, this decides whether the walker
   * gets to look at the change before they are walking it.
   *
   * "Mid-walk", not "pace-triggered" as this comment used to say: pace and
   * off-route rebuilds both go through `buildMidWalkRebuildRequest`, so the
   * flag has always covered both. The settings panel groups it accordingly.
   */
  autoResumeAfterRebuild: boolean;
  paceCheckIntervalMs: number; // enforced min: 30_000
  /** How far from the planned route (metres) before the app notices and asks. */
  deviationDistanceM: number;
  // Gates both learning ends: the preference pass over the "name your own
  // stops" text, and the post-walk feedback question. Client-side only — the
  // flag rides along in the request body and the server obeys it.
  preferenceLearningEnabled: boolean;
  /**
   * The walker's answer to the up-front consent screen (shown once, before the
   * first walk or purchase). `preferenceLearningEnabled` can only be true when
   * this is "granted": an unanswered screen is never an implicit yes.
   */
  learningConsent: LearningConsent;
  /** App language. "auto" follows the browser; "he"/"en" is the walker's choice. */
  uiLanguage: UiLanguageSetting;
  /**
   * Whether the "Recent requests" log survives the browser session — the
   * prompts the walker typed and the one line each of them came back with,
   * stored against their account.
   *
   * Deliberately its own flag rather than a second job for
   * `preferenceLearningEnabled`. "Remember what I like" and "show me what I
   * typed five minutes ago" are different promises: the first quietly changes
   * what the app builds, the second only shows the walker their own words back
   * and can be cleared on the spot. Folding them into one flag would mean
   * turning off preference learning silently deletes a visible UI feature.
   *
   * Client-side only, exactly like the flag above: it rides along in the
   * request body and the server obeys it.
   */
  historyPersistenceEnabled: boolean;
  /**
   * How much the walk points out along the way. Quiet: listed places and notable
   * ones only, rarely. Normal: plus mapped green spaces. Chatty: plus photo
   * hotspots and unverified finds (each with a warning). The rules per level live
   * in `LEVELS` (`discovery-cadence.ts`).
   */
  calloutLevel: CalloutLevel;
  /**
   * When the walker taps "Add a stop" / "Extend the hike": `propose` — the assistant
   * picks one place and asks if it fits; `ask` — it first asks what kind of place they want.
   */
  stopSuggestionMode: StopSuggestionMode;
  /** "Best route from here": keep the stop order, re-order, or ask each time (default). */
  routeOrderMode: RouteOrderMode;
  /**
   * Opt in to contributing anonymously to community recommendations and seeing
   * them (NEXT_PUBLIC_SOCIAL=1 only). A different purpose from
   * `preferenceLearningEnabled` ("personalize MY walks"), so it is its own flag,
   * default off, never implied by learning consent and never part of the
   * consent screen's yes/no.
   */
  socialSharingEnabled: boolean;
  /** Ask how the stops were when a walk ends (signed in). On unless the walker switched it off. */
  askStopFeedback: boolean;
}

export type LearningConsent = "unset" | "granted" | "declined";
export type UiLanguageSetting = "auto" | "he" | "en";

export function toLearningConsent(value: unknown): LearningConsent {
  return value === "granted" || value === "declined" ? value : "unset";
}

export function toUiLanguageSetting(value: unknown): UiLanguageSetting {
  return value === "he" || value === "en" ? value : "auto";
}

export const CALLOUT_LEVELS: readonly CalloutLevel[] = ["quiet", "normal", "chatty"];

export function toCalloutLevel(value: unknown): CalloutLevel {
  return CALLOUT_LEVELS.includes(value as CalloutLevel)
    ? (value as CalloutLevel)
    : "normal";
}

/** The confirm shown before the walker switches the after-walk question off, wherever they do it. */
export const stopFeedbackOffConfirm = (he: boolean) =>
  he ? "בטוח? ככה נשפר את המסלולים שלך." : "Sure? This is how we improve your routes.";

export const MIN_PACE_CHECK_INTERVAL_MS = 30_000;

export const DEFAULT_WALK_SETTINGS: WalkSettings = {
  // Both off by default. Testing settled it: pace drift is usually just how
  // someone feels like walking that day, so a brand-new walker should not have
  // their route silently rebuilt — or even be asked about it — until they say
  // they want that. Note this is deliberately *not* the same answer as
  // `toPaceResponseMode`'s fallback: "what does a new walker get" and "what
  // does an existing walker's stored blob become" are different questions, and
  // changing the second would retroactively switch off something a returning
  // walker already had.
  fastPaceMode: "off",
  slowPaceMode: "off",
  deviationMode: "auto",
  // Off: this is a rebuild taken on silence, not on a yes.
  continueHeadingOnSilence: false,
  // Also the old behaviour: before this flag existed, a pace rebuild always
  // resumed tracking on its own.
  autoResumeAfterRebuild: true,
  paceCheckIntervalMs: 60_000,
  deviationDistanceM: 20,
  // Off until the walker answers the consent screen.
  preferenceLearningEnabled: false,
  learningConsent: "unset",
  uiLanguage: "auto",
  // On by default, and honestly so: this one is visible in the panel it
  // persists and has a "Clear history" button next to it, which is what makes
  // defaulting it on defensible where a silent memory would not be.
  historyPersistenceEnabled: true,
  calloutLevel: "normal",
  socialSharingEnabled: false,
  askStopFeedback: true,
  stopSuggestionMode: "propose",
  routeOrderMode: "ask",
};

/**
 * A stored settings value as a mode this code can act on.
 *
 * These settings live in localStorage, so a returning walker's blob predates
 * this type and has no such field at all — and the one it does have is the old
 * `paceCheckEnabled` boolean. Reading that as the fallback is what keeps the
 * split from silently switching pace checking back on for someone who
 * deliberately turned it off: false meant "leave my route alone", which is
 * `off` in both directions.
 */
export function toPaceResponseMode(
  value: unknown,
  legacyPaceCheckEnabled: unknown,
): PaceResponseMode {
  if (PACE_RESPONSE_MODES.includes(value as PaceResponseMode)) {
    return value as PaceResponseMode;
  }

  if (legacyPaceCheckEnabled === false) {
    return "off";
  }

  return "auto";
}

/**
 * A stored settings value as a deviation mode.
 *
 * Unlike `toPaceResponseMode` there is no legacy flag to honour: before this
 * field existed nothing happened when a walker went off route at all, so no
 * returning walker has an off-route preference that could be overridden. A
 * missing field is simply someone who has never been asked, and they get the
 * same `ask` a brand-new walker gets.
 */
export function toDeviationResponseMode(value: unknown): DeviationResponseMode {
  if (PACE_RESPONSE_MODES.includes(value as DeviationResponseMode)) {
    return value as DeviationResponseMode;
  }

  return DEFAULT_WALK_SETTINGS.deviationMode;
}

export function clampPaceCheckInterval(ms: number): number {
  // A non-finite value would reach setInterval() and make it fire continuously.
  if (!Number.isFinite(ms)) {
    return DEFAULT_WALK_SETTINGS.paceCheckIntervalMs;
  }

  return Math.max(MIN_PACE_CHECK_INTERVAL_MS, ms);
}

export const MIN_DEVIATION_DISTANCE_M = 10;
export const MAX_DEVIATION_DISTANCE_M = 200;

export function clampDeviationDistance(m: number): number {
  if (!Number.isFinite(m)) return DEFAULT_WALK_SETTINGS.deviationDistanceM;
  return Math.min(MAX_DEVIATION_DISTANCE_M, Math.max(MIN_DEVIATION_DISTANCE_M, Math.round(m)));
}
