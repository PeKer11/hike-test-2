"use client";

import { useConsentSync, useServerConsent } from "@/lib/hooks/useConsentSync";
import dynamic from "next/dynamic";
import { setActiveAccess, accessBody, turnOffActiveAccess } from "@/lib/walk/active-access";
import { forgetAccessFacts } from "@/lib/walk/forget-access";
import { loadMapType, saveMapType, shownMapType } from "@/lib/map/map-type-choice";
import { PlacesLayerToggles } from "@/components/map/PlacesLayerToggles";
import { useBrowserFullscreen } from "@/lib/hooks/useBrowserFullscreen";
import { loadLayer, saveLayer } from "@/lib/map/layer-prefs";
import { isAccess, type Access } from "@/lib/walk/access";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ConstraintPanel } from "@/components/constraints";
import { DynamicMap } from "@/components/map";
import { EmptyState } from "@/components/ui/EmptyState";
import { ScreenBoundary } from "@/components/ui/ScreenBoundary";
import { usesGoogleMap } from "@/components/map/DynamicMap";
import { useGoogleKeyRejected } from "@/lib/map/google-auth";
import { MapCredits } from "@/components/map/MapCredits";
import { WORLDCOVER_ATTRIBUTION } from "@/lib/types/landcover";
import { DisplaySection, MapOptionsCard } from "@/components/map/MapOptionsCard";
import { WalkSectionTitle, WalkSlot } from "@/components/walk/WalkDetails";
import { WalkTurnDeck } from "@/components/walk/WalkTurnDeck";
import { WalkSettingsPanel } from "@/components/WalkSettingsPanel";
import { StandingFactsPanel } from "@/components/StandingFactsPanel";
import { MoreGroup, MoreRow, MoreSeg, MoreSheet } from "@/components/ui/MoreSheet";
import { BaseMapRow, DayNightRow, RowIcon } from "@/components/planner/MoreRows";
import {
  HikeSearchPanel,
  PlacePromptPanel,
  RouteResults,
  TrailIntelligencePanel,
  WalkCompanionPanel,
  WalkPlanResults,
} from "@/components/route";
import { DirectionOptionsSheet } from "@/components/walk/DirectionOptionsSheet";
import type { DiscoveryItem } from "@/lib/types/discovery";
import { OffRouteCard } from "@/components/walk/OffRouteCard";
import { WalkHud, type WalkNotice } from "@/components/walk/WalkHud";
import { detectedNote, mayAddToWalk } from "@/lib/walk/detected-note";
import type { WalkAlert } from "@/components/walk/WalkAlertCard";
import type { WalkStatsData } from "@/components/walk/WalkStatsBar";
import { WalkFinishCard, type WalkFinishData } from "@/components/walk/WalkFinishCard";
import { WalkFeedbackCard } from "@/components/walk/WalkFeedbackCard";
import { googlePlaceId } from "@/lib/preferences/memory-proposal";
import { AssistantChat, type AssistantBuild } from "@/components/assistant/AssistantChat";
import type { WalkCompanionInput } from "@/lib/types/walk-companion";
import { canSwapNow, DEFAULT_STREET_LEVEL } from "@/lib/walk/route-comfort";
import { checkComfort, comfortApplies, readStreetPrefs } from "@/lib/walk/route-comfort-client";
import { readTastes } from "@/lib/assistant/defaults";
import { sendTasteEvent } from "@/lib/route-choice/learn-client";
import { walkPlanRequestBody } from "@/lib/walk/plan-request";
import type { ChatAction, ProposalRoute } from "@/lib/walk/chat/reply";
import { basisCheck, previewFromPlan, violationText, type ProposalBasis, type ProposalPreview, appliedNote, endClock, fitTolerance, pickFit } from "@/lib/walk/chat/proposal";
import { budgetRepair, validatePlan, BUDGET_SLACK_MIN } from "@/lib/walk/plan-validator";
import type {
  Attraction,
  AttractionCategory,
  NearbyPlace,
  WalkPlan,
} from "@/lib/types";
import { Button, Card } from "@/components/ui";
import { SideTabs, type SideTab } from "@/components/planner/SideTabs";
import { FriendsPanel } from "@/components/walks/FriendsPanel";
import { MyWalksPanel } from "@/components/walks/MyWalksPanel";
import { R58Icon } from "@/components/ui/r58-icons";
import { Group, Line, Sheet } from "@/components/ui/r58";
import { PlanCard, PlanTicketActions } from "@/components/shell/PlanCard";
import { PlanTopBar } from "@/components/shell/PlanTopBar";
import { plainTitle } from "@/components/shell/HomeView";
import { PLAN_COPY } from "@/components/route/plan-copy";
import { ScreenHeader } from "@/components/shell/ScreenHeader";
import { WalksBand } from "@/components/shell/WalksBand";
import { WalksTabs } from "@/components/shell/WalksTabs";
import { useWalksSummary } from "@/lib/hooks/useWalksSummary";
import { useFollowHere } from "@/lib/hooks/useFollowHere";
import { ChatIcon, CloseIcon, CollapseIcon, ExpandIcon, RefreshIcon, StopIcon } from "@/components/ui/icons";
import { BTN, BTN_ALT, BTN_SM } from "@/components/ui/panel-style";
import { classifyPoint } from "@/lib/places/safety-zones";
import { presenceEnabled } from "@/lib/social/flag";
import { PresencePublisher } from "@/lib/social/presence-publisher";
import { getMyProfile, type PresenceAudience } from "@/lib/social/profiles";
import { useMeetNames, meetLabel } from "@/lib/hooks/useMeetNames";
import { useSocialInbox } from "@/lib/hooks/useSocialInbox";
import { incomingPending, meetPlaceFromAttraction, respondToRequest, type MeetChoice, type MeetPlace } from "@/lib/social/walk-requests";
import { listFriends } from "@/lib/walks/friends";
import { resolvePlaces, resolveSharedStops } from "@/lib/walks/friend-plan";
import { SavedPlacePicker } from "@/components/places/SavedPlacePicker";
import { SavedPlacesTab } from "@/components/places/SavedPlacesTab";
import { markStopsVisited } from "@/lib/places/saved-places";
import { finishLabel, googleKindTags } from "@/lib/places/google-kind";
import { fetchRuns, lastRunOf, recordRun } from "@/lib/walks/walk-runs";
import { geometryFacts, newWalkFromPlan, previewPathOf, rebuildFromSaved, saveBuiltWalk, stopsFromAttractions, titleForWalk, updateWalk, withWalkClient } from "@/lib/walks/walk-history";
import { PlaceSearch, WaypointList } from "@/components/waypoints";
import {
  useCollapseFlow,
  useConstraints,
  useHikeSearch,
  useIsSignedIn,
  useMapInteraction,
  useRouteCalculation,
  useTrailIntelligence,
  useWakeLock,
  useWalkSettings,
  useWalkTicker,
  useWaypoints,
} from "@/lib/hooks";
import type { Coordinates, Waypoint } from "@/lib/types";
import { calculateViaDirections } from "@/lib/optimization/route-planner";
import type { SavedStop, SavedWalk } from "@/lib/walks/saved-walks";
import { formatDistance, haversineDistance } from "@/lib/utils/geo";
import { getUnits } from "@/lib/utils/units";
import { DEFAULT_PACE_MIN_PER_KM } from "@/lib/walk/pace";
import { visitMinutes } from "@/lib/assistant/state";
import type { WalkSettings } from "@/lib/types/walk-settings";
import { downloadCsv, downloadGpx } from "@/lib/walk/gpx-exporter";
import { AttractionDistancesPanel } from "@/components/walk/AttractionDistancesPanel";
import { PACE_CONFIRMATION_TIMEOUT_MS } from "@/components/walk/PaceConfirmationNotification";
import { DEVIATION_CONFIRMATION_TIMEOUT_MS } from "@/components/walk/DeviationConfirmationNotification";
import { PaceChecker } from "@/lib/walk/pace-checker";
import { DeviationMonitor } from "@/lib/walk/deviation-monitor";
import { OffRouteDismissal } from "@/lib/walk/off-route-dismissal";
import { undoTargetFor } from "@/lib/walk/undo-target";
import { HeadingMonitor } from "@/lib/walk/heading-monitor";
import {
  detectDeviation,
  OffRouteGate,
  remainingRoute,
} from "@/lib/walk/deviation-detector";
import {
  ADVISOR_CARD_TTL_MS,
  ADVISOR_STOP_QUIET_RADIUS_M,
  ENGINE_MAX_ACCURACY_M,
  LOCAL_REJOIN_MAX_DEVIATION_M,
  LOW_ACCURACY_WINDOW_MS,
} from "@/lib/walk/walk-cadence";
import { HeadingSmoother } from "@/lib/walk/heading-smoother";
import { requestCompassPermission } from "@/lib/hooks/useCompassHeading";
import { useWalkerHeading } from "@/lib/hooks/useWalkerHeading";
import { LiveSpeed } from "@/lib/walk/live-speed";
import { SpeedEstimator } from "@/lib/walk/speed-estimator";
import { DotStabilizer } from "@/lib/walk/dot-stabilizer";
import { TrailFilter, withLiveTail } from "@/lib/walk/trail-filter";
import { PaceAdvisor, type PaceAdvice } from "@/lib/walk/pace-advisor";
import { PACE_MISMATCH_LENGTHEN_MIN_SPARE, PaceMismatchWatcher, type PaceMismatchOffer } from "@/lib/walk/pace-mismatch";
import {
  detourMinutes,
  isNearAnyStop,
  isLowAccuracy,
  nextStopAlongM,
  pickShownSpeed,
  progressAlong,
  steadyWalkedM,
  routeDirectionDeg,
  spareMinAtPace,
  timeToFinishMin,
} from "@/lib/walk/walk-stats";
import { RouteEndDetector } from "@/lib/walk/route-end";
import { isRealCompletion } from "@/lib/walk/walk-completion";
import { applyOps, planWire, remainingBudgetMin, sameStops, seedPlanState, withStops, type PlanOp, type PlanState, noRepeatFor } from "@/lib/walk/plan-state";
import { opsFromText } from "@/lib/walk/chat/constraints";
import {
  pathLengthM,
  rejoinBlock,
  rejoinCandidates,
  spliceRoute,
  turnInstruction,
  WALK_TO_ROAD_FIRST_M,
  withOutcomeTag,
  type RejoinOutcome,
} from "@/lib/walk/rejoin";
import { spd, walkCopy } from "@/lib/walk/walk-copy";
import { useUnits } from "@/lib/utils/use-units";
import { routeNoStopWalk, stopsAfterRemoval } from "@/lib/walk/remove-stop";
import { orsViaRouter, spliceStopIntoWalk } from "@/lib/walk/add-stop-splice";
import { emptyVersions, recordVersion, replaceCurrentVersion, selectVersion, showsVersionBar, versionKey, type PlanVersions } from "@/lib/walk/plan-versions";
import { PlanVersionStepper, PlanVersionsBar } from "@/components/planner/PlanVersionsBar";
import { WalkRecorder } from "@/lib/walk/walk-recorder";
import { gpsDebug } from "@/lib/geo/gps-debug";
import type { LocateState } from "@/lib/geo/locate";
import { clearActiveWalk, saveActiveWalk, type ActiveWalkSnapshot } from "@/lib/walk/active-walk-store";
import { locateOnce } from "@/lib/geo/here";
import { useBrowserLang } from "@/lib/hooks/useBrowserLang";
import { publishUserLang, publishUserPosition } from "@/lib/geo/user-position";
import { dropPickIfRemoved, togglePick } from "@/lib/route/stop-pick";
import { requestVariant } from "@/lib/walks/variant-client";
import { upcomingStops as stopsAhead } from "@/lib/walk/upcoming-stops";
import { decideWalkAgain, mayBackfillGeometry, startAsStop, stopsForJoin, transitLinkTo, type WalkAgainDecision, type WalkAgainMode, type WalkAgainOption } from "@/lib/walks/walk-again";
import { WalkAgainSheet } from "@/components/walks/WalkAgainSheet";
import { PlannerBridge, type AppView, type WalksTab } from "@/lib/shell/planner-bridge";
import { WalkTracker } from "@/lib/walk/walk-tracker";
import type { PaceUpdate } from "@/lib/walk/walk-tracker";
import { SimulatedWalkTracker } from "@/lib/walk/simulated-walk-tracker";
import { WalkRecordingPanel } from "@/components/WalkRecordingPanel";
import { PoiAnnouncer, type Announcement } from "@/lib/walk/poi-announcer";
import { DiscoveryLoader, itemToPlace } from "@/lib/walk/discovery-loader";
import { STOP_QUIET_M } from "@/lib/walk/discovery-cadence";
import { calloutsSuppressed, canOfferAdd } from "@/lib/walk/detour-offer";
import { relatePlace } from "@/lib/walk/poi-relation";
import type { OfferedOption, OptionsContext } from "@/lib/walk/options-request";
import { GoodFixStreak } from "@/lib/walk/good-fix-streak";
import {
  VISIT_RADIUS_METERS,
  VisitTracker,
  excludeVisited,
} from "@/lib/walk/visit-tracker";
import {
  replanPaceDirection,
  ReplanTrigger,
  type ReplanReason,
} from "@/lib/walk/replan-trigger";
import {
  buildDeviationRebuildRequest,
  buildHeadingContinuedRebuildRequest,
  buildExtendedTimeRebuildRequest,
  buildOptionRebuildRequest,
  buildDropStopsRebuildRequest,
  buildPaceRebuildRequest,
  buildShortenRebuildRequest,
  pickShortenStop,
  stopSavingsM,
  MIN_REBUILD_MINUTES,
  buildAddPlaceRebuildRequest,
  buildRecallRebuildRequest,
  promptWalkBuildOptions,
  setSimulatedPaceDrift,
  stopsLostInRebuild,
  sustainedPaceMinPerKm,
  toggleSimulatedStray,
  type LostStop,
  type SimulatedPaceDrift,
} from "@/lib/walk/planner-actions";
import { ConsentGate } from "@/components/onboarding/ConsentGate";
import { DroppedStopsPanel } from "@/components/walk/DroppedStopsPanel";
import { useWalkCompanion, type CompanionSnapshot } from "@/lib/hooks/useWalkCompanion";
import { useShortcutOffer } from "@/lib/hooks/useShortcutOffer";
import type { AmenityItem } from "@/lib/walk/companion/amenity-detour";
import { useWalkChat } from "@/lib/hooks/useWalkChat";
import { chatAmenityItems } from "@/lib/walk/chat/amenities";
import { WalkChatBox } from "@/components/walk/WalkChatBox";
import { useBackToClose } from "@/lib/hooks/useBackToClose";
import { shortcutCopy } from "@/lib/walk/shortcut";
import { useCommunityBadges, useSocialOptInSync } from "@/lib/hooks/useCommunityBadges";
import { cleanOsmPoiKeys, whitelistWalkEnd } from "@/lib/llm/walk-end-whitelist";
import { FORGOTTEN_EVENT } from "@/lib/preferences/forget-client";
import { parseMemoryWire, type CompanionMemoryWire } from "@/lib/preferences/companion-memory-wire";
import { planAmenityDetour } from "@/lib/walk/companion/amenity-route";
import {
  alertBlocksCompanion,
  amenityForAnswer,
  amenityItemsFromPlaces,
  detectUiLang,
  pickAddOptions,
  pickAddPlace,
  pickGreenTarget,
  TowardGreenTracker,
} from "@/lib/walk/companion/companion-glue";
import type { AnsweredQuestion } from "@/lib/walk/companion/companion-engine";
import type { AddOffer } from "@/lib/walk/companion/producers/pace";
import { arrivalMinutes, isDayOnly } from "@/lib/walk/night-fit";
import { sunsetMs } from "@/lib/walk/companion/sun";
import type { AmenityKind } from "@/lib/walk/companion/companion-types";
import { buildWalkEndInput, persistWalkEndFromBrowser } from "@/lib/walk/companion/walk-end";
import {
  buildHabitWalkEnd,
  FoodDwellTracker,
  resolveTimeZone,
} from "@/lib/walk/companion/habit-walk-end";
import { HabitHintChip } from "@/components/planner/HabitHintChip";
import type { HabitHint } from "@/lib/preferences/habit-hints";
import { foodAmenityItems } from "@/lib/walk/companion/habit-ticker";
import { companionText } from "@/lib/walk/companion-copy";
import {
  planDirectionOptions,
  planHeadBackOption,
  routeDirectionOptions,
  type OfferTheme,
} from "@/lib/walk/options-request";
import { readTtsOptIn, ttsSupported, writeTtsOptIn } from "@/lib/walk/tts";

/** How long "back to the previous way" stays after the walk moves to a way with fewer alleys. */
const LIT_RESTORE_WINDOW_MS = 60_000;
/** A GPS fix older than this is stale: nothing re-routes automatically from it. */
const STALE_FIX_MS = 20_000;
/** Real 1 Hz GPS arrives 1000 +- 40 ms (late fixes bunch up); a 1000 ms gate dropped a third of the fixes and a 900 ms one still dropped 4-16 %. 500 ms caps a fast simulator at 2 Hz. */
const POSITION_PUBLISH_MS = 500;
/** A place proposed in the chat has no id of its own: its position (to about a metre) is its id. */
/** A proposed place this close to a stop that stays on the walk is that stop. */
const SAME_PLACE_M = 40;
const chatPlaceId = (c: { lat: number; lng: number }) => `chat-${Math.round(c.lat * 1e5)}-${Math.round(c.lng * 1e5)}`;

type PlannerMode = "manual" | "hike-search" | "walk-companion";

// One level of undo: the plan the walker was on before the last automatic re-plan.
interface PlanSnapshot {
  plan: WalkPlan;
  input: WalkCompanionInput;
  geometry: Coordinates[];
  startTime: number;
  /** The route rules (stroller/wheelchair access) the plan was built with, restored on undo. */
  routeRules?: AssistantBuild["routeRules"];
  /** Minutes and metres walked before this plan's leg began, so "back to previous route" can restore the walk's totals. */
  banked?: { minutes: number; meters: number };
}

// Comfortably past `deviation-detector.ts`'s 50 m re-route threshold, and not
// so far that the stray leaves the map view it was triggered from.
const SIMULATED_STRAY_METERS = 80;

// How long a build is allowed to take before we stop waiting for it.
//
// Building a walk runs Overpass discovery and a chain of ORS calls in sequence,
// and on a wide radius with several stops it legitimately takes a minute or
// more — 72s observed locally on 2026-08-18. Until now this request carried no
// deadline of its own at all, so where it gave up was whatever the browser
// decided, which is how a 42s build died on "Network error. Please try again."
// in the same session that a 72s one came back fine. The deadline is ours now,
// and it sits past the slowest real build rather than near the average one:
// this is a foreground action the walker is watching, so failing early on a
// request that was about to succeed costs far more than waiting.
const WALK_PLAN_TIMEOUT_MS = 120_000;

// A rebuild the walker did not ask for, while they are standing on a route that
// already works. Far shorter than the foreground deadline above: the old route
// is a safe place to fall back to, so there is no reason to keep them waiting
// two minutes for the new one.
const MIDWALK_REBUILD_TIMEOUT_MS = 45_000;

// When a build stops looking normal and starts looking stuck. Well past a
// typical build, well short of the deadline — the walker is told it is still
// running, not that anything is wrong. Deliberately no retry behind it: a
// rebuild re-runs Overpass and ORS, so retrying a slow-but-succeeding request
// would double the load that made it slow.
const WALK_PLAN_SLOW_AFTER_MS = 20_000;

const WALK_PLAN_TIMEOUT_MESSAGE =
  "That took longer than we could wait. Try a smaller search radius or fewer stops.";

interface WalkPlannerAppProps {
  /** True while the frame around this planner fills the viewport. Only drives
      density — every control works identically in both states. */
  isExpanded?: boolean;
  /** Asks the frame around this planner to fill the viewport (or not). Called
      with `true` when a walk starts so the map gets the whole screen. */
  onRequestExpand?: (expanded: boolean) => void;
  /** The signed-in walker's saved pace and interests, read on the server. Passed
      straight through to the companion form, which opens on them. */
  suggestedPace?: number | null;
  suggestedCategories?: AttractionCategory[] | null;
  /** The shell's current screen. Walks and Social show this planner's side panel full-size (no map); Plan and Walk show it as before. Undefined = the planner on its own (tests, legacy). */
  view?: AppView;
  /** Which Walks segment the URL asks for (?view=walks&tab=…). */
  walksTab?: WalksTab;
  /** How the screens around the planner read from it and ask things of it. */
  bridge?: PlannerBridge;
  /** Ask the shell to move to another screen (e.g. after "walk again"). */
  onNavigate?: (view: AppView) => void;
}

// Browser only, like the map: it pulls in the Google map and, through it, Leaflet modules that touch `window` on import.
const ExploreScreen = dynamic(() => import("@/components/explore/ExploreScreen").then((m) => m.ExploreScreen), { ssr: false });

/** The ways of walking again this app can run. (Reverse arrives with variants.) */
const WALK_AGAIN_SUPPORTED: ReadonlySet<WalkAgainMode> = new Set<WalkAgainMode>([
  "start_now",
  "resume",
  "join_nearest",
  "walk_to_start",
  "reroute_from_here",
  "same_style_here",
  "transit_to_start",
  "reverse",
]);

// The planner fills whatever box it is given: the small embedded frame on /app
// and the same frame expanded to the viewport are the same mounted component,
// so nothing here may assume a viewport-sized container. Sizing is `h-full` and
// the breakpoints are container queries (`@4xl:`), not viewport ones.
export function WalkPlannerApp({
  isExpanded = false,
  onRequestExpand,
  suggestedPace = null,
  suggestedCategories = null,
  view,
  walksTab,
  bridge,
  onNavigate,
}: WalkPlannerAppProps) {
  // Google may still reject the key in this page (a preview address it does not allow): then the Leaflet map is shown.
  const googleKeyRejected = useGoogleKeyRejected();
  // Re-render the whole walk screen when the walker flips km / miles on Me (the copy tables read it as they render).
  const units = useUnits();
  const googleMap = usesGoogleMap && !googleKeyRejected;
  // Small-frame density. Never gates functionality — only padding and type size.
  const compact = !isExpanded;
  // The default experience is the City Walk flow alone. Manual/Hike planning,
  // the waypoint list, the constraints and the raw place search live behind the
  // "Advanced planning" escape hatch below.
  const [plannerMode, setPlannerMode] = useState<PlannerMode>("walk-companion");
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  // The Plan form's request box: what is typed (unsent), a way to send it, and the header chip's "change the start" tap.
  const [promptText, setPromptText] = useState("");
  const findPromptRef = useRef<(() => Promise<void>) | null>(null);
  const [openMoreTick, setOpenMoreTick] = useState(0);
  const [startTick, setStartTick] = useState(0);
  const [chatsTick, setChatsTick] = useState(0);
  const [endAsk, setEndAsk] = useState(false);
  const [walkMoreOpen, setWalkMoreOpen] = useState(false);
  const [detailsEndConfirm, setDetailsEndConfirm] = useState(false);
  useEffect(() => {
    if (!detailsEndConfirm) return;
    const timer = window.setTimeout(() => setDetailsEndConfirm(false), 5000);
    return () => window.clearTimeout(timer);
  }, [detailsEndConfirm]);
  const [walkMoreSub, setWalkMoreSub] = useState<"settings" | "brief" | "rec" | null>(null);
  const [moreBriefOpen, setMoreBriefOpen] = useState(false);
  const [themePreset, setThemePreset] = useState<{ id: string; tick: number } | null>(null);
  const [hikeSearchOriginInput, setHikeSearchOriginInput] = useState({
    lat: "31.7683",
    lng: "35.2137",
  });
  const [useMapClickForHikeOrigin, setUseMapClickForHikeOrigin] = useState(false);
  const {
    waypoints,
    setWaypoints,
    addWaypoint,
    updateWaypoint,
    removeWaypoint,
    reorderWaypoints,
    toggleRequired,
    setStartWaypoint,
    setEndWaypoint,
    setWaypointTimeWindow,
    clearWaypoints,
  } = useWaypoints();
  const {
    constraints,
    toggleMaxDistance,
    setMaxDistanceKm,
    toggleTimeWindows,
    setDefaultTimeWindow,
    toggleFixedStartEnd,
  } = useConstraints();
  const { route, isLoading, error, calculateRoute, clearRoute, applyRoute } =
    useRouteCalculation();
  const { isSearching, error: hikeSearchError, findHike, cancelSearch } =
    useHikeSearch();
  const [walkPlan, setWalkPlan] = useState<WalkPlan | null>(null);
  // Plan-time routine chip from /api/walk-plan (fixed EN/HE text, consent-gated server side).
  const [habitHints, setHabitHints] = useState<HabitHint[]>([]);
  const [walkPlanError, setWalkPlanError] = useState<string | null>(null);
  const [isWalkPlanLoading, setIsWalkPlanLoading] = useState(false);
  // A build that is past `WALK_PLAN_SLOW_AFTER_MS` and still running.
  const [isWalkPlanSlow, setIsWalkPlanSlow] = useState(false);
  const {
    settings: walkSettings,
    setSettings: setWalkSettings,
    loaded: walkSettingsLoaded,
  } = useWalkSettings();
  const isSignedIn = useIsSignedIn();
  useConsentSync(isSignedIn && walkSettingsLoaded, walkSettings.learningConsent, walkSettings.preferenceLearningEnabled);
  const consentChecked = useServerConsent(walkSettingsLoaded, walkSettings.learningConsent, (granted) =>
    setWalkSettings({ learningConsent: granted ? "granted" : "declined", preferenceLearningEnabled: granted }),
  );
  // Set when a walk ends: the stops that walk was made of, each of which the
  // walker can rate on its own. Null means "don't ask".
  const [feedbackAttractions, setFeedbackAttractions] = useState<
    Attraction[] | null
  >(null);
  // Every stop that was on the current walk, whatever later changes of route took off it: what the feedback card lists.
  const [feedbackVisitedIds, setFeedbackVisitedIds] = useState<string[]>([]);
  const walkStopsRef = useRef(new Map<string, Attraction>());
  const noteWalkStops = (stops: Attraction[]) => stops.forEach((a) => walkStopsRef.current.set(a.id, a));
  const [showWalkedPath, setShowWalkedPath] = useState(true);
  const [finishData, setFinishData] = useState<WalkFinishData | null>(null);
  // Bumps when the walker starts over: the planner chat opens a new conversation (the old one was about that walk).
  const [chatResetTick, setChatResetTick] = useState(0);
  // "Keep walking" on the end-of-route card: do not ask again this walk.
  const [finishKeepWalking, setFinishKeepWalking] = useState(false);
  const walkInputRef = useRef<WalkCompanionInput | null>(null);
  const walkStartTimeRef = useRef<number>(0);
  const latestPaceUpdateRef = useRef<PaceUpdate | null>(null);
  /** Where the walker stood when a mid-walk rebuild landed; the swap's `handleStartWalk` shows the dot there, not at the request's origin. */
  const swapHereRef = useRef<Coordinates | null>(null);
  // Read by the PaceChecker callback, which closes over a stale render's state.
  const walkPlanRef = useRef<WalkPlan | null>(null);
  // The walk's constraints and first stops (docs/MEMORY-RECSYS-REDESIGN-PLAN-2026-11-29.md): seeded at Start, kept
  // across rebuilds and reloads, gone at End walk. `statedBudgetRef`: a time the planner chat heard before the walk.
  const planStateRef = useRef<PlanState | null>(null);
  const statedBudgetRef = useRef<number | undefined>(undefined);
  const statedExcludedRef = useRef<AttractionCategory[]>([]);
  /** The walk is a loop only because the planner chat chose it for an open walk: its plan state does not hold the loop as a rule. */
  const appLoopRef = useRef(false);
  const applyPlanOps = (ops: PlanOp[]) => {
    if (!planStateRef.current || ops.length === 0) return;
    planStateRef.current = applyOps(planStateRef.current, ops, Date.now(), { visitedIds: visitTrackerRef.current?.visitedIds }).state;
  };
  // Minutes left of a time the walker stated (from when they said it), or undefined when they stated none.
  const statedBudgetLeft = () => (planStateRef.current ? remainingBudgetMin(planStateRef.current, Date.now()) : undefined);
  // Why a rebuilt route may not replace the walk (it breaks what the walker asked for), or null.
  const planRefusal = (plan: WalkPlan, droppedIds: string[] = [], judged: { at?: number; walked?: Coordinates[] } = {}): string | null => {
    const ps = planStateRef.current;
    if (!ps) return null;
    // Every caller is judged against the walked street, whether or not it kept the track from when it asked.
    const v = validatePlan(plan, ps, judged.at ?? Date.now(), { droppedIds, visitedIds: visitTrackerRef.current?.visitedIds, walked: judged.walked ?? [...walkedTrackRef.current] });
    return v.length > 0 ? violationText(v, uiLang === "he" ? "he" : "en") : null;
  };
  const pinnedAttractionIdsRef = useRef<string[]>([]);
  const [pinnedAttractionIds, setPinnedAttractionIds] = useState<string[]>([]);
  const [previousPlan, setPreviousPlan] = useState<PlanSnapshot | null>(null);
  // The walks built in this Plan visit (before the walk starts), so the walker can go back to any of them.
  const [versions, setVersions] = useState<PlanVersions<{ snap: PlanSnapshot; pins: string[]; saved: Promise<string | null> | null }>>(emptyVersions);
  const spliceChainRef = useRef<Promise<void>>(Promise.resolve());
  const [pinnedTimeWarning, setPinnedTimeWarning] = useState<string | null>(null);
  // What the mid-walk rebuilds have taken off this walk so far, and haven't
  // given back. A running total for the whole walk, not the last rebuild's —
  // see `stopsLostInRebuild`.
  const [lostStops, setLostStops] = useState<LostStop[]>([]);
  const walkTrackerRef = useRef<WalkTracker | SimulatedWalkTracker | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  // Set by the chat's start buttons; the effect below starts the walk once `isSimulating` has settled.
  const [startRequested, setStartRequested] = useState(false);
  // Whether the simulated walker is currently off the planned line. Mirrors the
  // tracker's own flag, which is a ref and so cannot re-label the button.
  const [isSimulatedStray, setIsSimulatedStray] = useState(false);
  // The stray is a routed detour now, so there is a network call between the
  // click and the walker moving off the line. Without this the button looks
  // dead for as long as ORS takes.
  const [isStrayLoading, setIsStrayLoading] = useState(false);
  const [strayNotice, setStrayNotice] = useState<string | null>(null);
  // Which way the simulated walker's pace has been pushed, for the buttons' state.
  const [simulatedPaceDrift, setSimulatedPaceDriftState] =
    useState<SimulatedPaceDrift>(null);
  const paceCheckerRef = useRef<PaceChecker | null>(null);
  const walkSettingsRef = useRef<WalkSettings>(walkSettings);
  const walkRecorderRef = useRef<WalkRecorder | null>(null);
  // What is near the route (loaded once per route, classified locally) and which
  // of it the walker has been told about. Both outlive a re-plan — a place seen
  // stays seen — and are cleared only when the walk ends.
  // The Discovery Collection is the registered tier of that store: one scan per
  // route geometry (plus the uncovered stretch of a splice), framed against the
  // route so callouts use cross-track left/right, never a noisy heading.
  const discoveryRef = useRef<DiscoveryLoader | null>(null);
  const announcerRef = useRef<PoiAnnouncer | null>(null);
  // Every accepted fix of this walk (the track the direction options must not
  // retrace) and where the walk began (the anchor when nothing else is).
  const walkedTrackRef = useRef<Coordinates[]>([]);
  // Decides which fixes become trail, so a phone standing still draws no scribble.
  const trailFilterRef = useRef(new TrailFilter());
  /** Decides where the shown dot sits: it holds while the phone stands (see dot-stabilizer.ts). */
  const dotStabilizerRef = useRef(new DotStabilizer());
  /** The stabilizer moved the dot on a fix the 500 ms gate skipped: the next published fix carries it. */
  const dotPendingRef = useRef<Coordinates | null>(null);
  /** The shown dot did not move on the current fix: the route line must not slide either. */
  const dotStillRef = useRef(false);
  const offRouteGateRef = useRef(new OffRouteGate());
  // Bumped when the track gains a point (at most once a second), so the map gets a new array only then.
  const [walkedVersion, setWalkedVersion] = useState(0);
  const walkStartPointRef = useRef<Coordinates | null>(null);
  // Mirrors "a card is up" for the per-fix callout gate, which runs in a closure.
  const cardVisibleRef = useRef(false);
  // Written in the same place as the state they mirror, so the per-fix gate sees an
  // off-route / ask card on the very fix that raises it (before the next render).
  const offRouteDismissedRef = useRef(false);
  // "All OK, continue": lifts only on a real rejoin, a clearly further stray, or 15 minutes (never one jittery fix).
  const dismissalRef = useRef(new OffRouteDismissal());
  const lastDeviationRef = useRef({ atMs: 0, deviationM: 0 });
  const deviationConfirmationRef = useRef(false);
  // The ONE "While you're here" line the off-route card may carry.
  const [whileHereNote, setWhileHereNote] = useState<string | null>(null);
  const [callouts, setCallouts] = useState<Announcement[]>([]);
  const [selectedCallout, setSelectedCallout] = useState<Announcement | null>(null);
  // Lives for the whole walk — a re-plan must not forget what was already seen.
  const visitTrackerRef = useRef<VisitTracker | null>(null);
  // Render mirror of the tracker's set: the tracker is a ref, so the stops list
  // can't strike a stop through until the ids reach state.
  const [visitedAttractionIds, setVisitedAttractionIds] = useState<string[]>([]);
  // Also lives for the whole walk: each re-plan builds a fresh PaceChecker, so a
  // trigger owned by the checker would reset its cooldown on every re-plan and
  // never actually throttle them.
  const replanTriggerRef = useRef<ReplanTrigger | null>(null);
  // The standing mid-walk question, for a direction the walker set to "ask".
  // Null when there is nothing to ask.
  const [paceConfirmation, setPaceConfirmation] = useState<ReplanReason | null>(
    null,
  );
  const paceConfirmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // Decides when being off route is worth acting on. Rebuilt per walk like the
  // PaceChecker; unlike the pace trigger it carries nothing across a re-plan,
  // because a re-plan is exactly the event that ends the excursion it was
  // watching.
  const deviationMonitorRef = useRef<DeviationMonitor | null>(null);
  // Which way the walker has been going, asked for at exactly one moment: when
  // the off-route question below lapses unanswered. Fed from the same throttled
  // handler as the deviation monitor so the two windows are measured off the
  // same cadence of fixes.
  const headingMonitorRef = useRef<HeadingMonitor | null>(null);
  // The standing "you're off route — redraw?" question, for `deviationMode: ask`.
  const [deviationConfirmation, setDeviationConfirmation] = useState(false);
  const deviationConfirmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // `isOffRoute` as a closure-safe read. The banner's timeout fires 90 seconds
  // after the render that armed it, and by then the state that render captured
  // may say the walker is still astray when they have long since rejoined.
  const isOffRouteRef = useRef(false);
  const buildWalkRequestIdRef = useRef(0);
  // A mid-walk rebuild is in flight (the walk still runs on its old route), and the
  // latest assistant build that arrived meanwhile, waiting for it to finish.
  const midWalkRebuildInFlightRef = useRef(false);
  const queuedMidWalkBuildRef = useRef<{
    input: WalkCompanionInput;
    options: Parameters<typeof handleBuildWalk>[1];
    resolve: (plan: WalkPlan | null) => void;
  } | null>(null);
  // Aborts the build in flight, if any: the overlay's "Keep my current route"
  // and End walk both go through it.
  const cancelBuildRef = useRef<(() => void) | null>(null);
  // Bumped whenever an in-flight hike search must be abandoned (clear / mode switch / unmount)
  const hikeSearchTokenRef = useRef(0);
  const lastGpsUpdateRef = useRef<number>(0);
  const walkGeometryRef = useRef<Coordinates[]>([]);
  // Where the walker was last matched onto `walkGeometryRef.current`, so the
  // next fix can be matched near it instead of anywhere on the route. Reset to
  // null whenever a walk starts — including the re-plan restart, which swaps in
  // new geometry an old index means nothing against.
  const lastSegmentIndexRef = useRef<number | null>(null);
  const [lastWalkInput, setLastWalkInput] = useState<WalkCompanionInput | null>(null);
  // Explicit mode: stops the user named in free text, applied to the next build.
  const [promptAttractions, setPromptAttractions] = useState<Attraction[] | null>(
    null,
  );
  // Whether those named stops are the whole walk or just its must-haves. Off
  // because naming three places and allowing three hours asks for three places,
  // not for as many places as three hours holds — leftover time is not a
  // request. The walker turns it on in the prompt panel when it is.
  const [fillPromptWalk, setFillPromptWalk] = useState(false);
  // Walk length read out of that same free text, handed to the companion panel
  // as a starting value for its time field. Null until a prompt states one.
  const [promptDurationMinutes, setPromptDurationMinutes] = useState<
    number | null
  >(null);
  // How many stops that same free text asked for ("bring me 3 famous places"),
  // and whether it asked for famous ones. Both describe the current prompt, not
  // the form, so they are sent with every build until a new prompt replaces
  // them — including the "+ 15 min and retry" rebuild, which is still the same
  // request for three places.
  const [promptStopCount, setPromptStopCount] = useState<number | null>(null);
  const [promptMaxEndDistanceKm, setPromptMaxEndDistanceKm] = useState<
    number | null
  >(null);
  const [promptSearchRadiusKm, setPromptSearchRadiusKm] = useState<
    number | null
  >(null);
  const [promptNotableOnly, setPromptNotableOnly] = useState(false);
  // The area that same free text named, geocoded — handed to the companion panel
  // as a starting value for its origin. Null until a prompt resolves one.
  const [promptOrigin, setPromptOrigin] = useState<Coordinates | null>(null);
  // Candidate pins for the places currently listed in PlacePromptPanel — shown
  // until they either become real waypoints or the list they came from is gone.
  const [previewPlaces, setPreviewPlaces] = useState<Attraction[]>([]);
  // A saved walk drawn on the map from the "My walks" list (dashed route + its stops); the plan underneath is untouched.
  const [walkPreview, setWalkPreview] = useState<{ id: string; walk?: SavedWalk; title: string; waypoints: Waypoint[]; path: Coordinates[]; geometry: Coordinates[] } | null>(null);
  // Places the walker tapped "Add to walk" on before a walk exists; they join the next build.
  const [wishlist, setWishlist] = useState<Attraction[]>([]);
  // The chat's build callback outlives the render it was created in; read the latest queue through this ref.
  const wishlistRef = useRef(wishlist);
  wishlistRef.current = wishlist;
  const [recordedPointCount, setRecordedPointCount] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [currentPosition, setCurrentPosition] = useState<Coordinates | null>(null);
  // The stop row the walker tapped on Plan (its place is shown on the map), and the request that makes the map pan to it.
  const [pickedStopId, setPickedStopId] = useState<string | null>(null);
  // The assistant chat has no message yet: Plan greets the walker above the map.
  const [chatEmpty, setChatEmpty] = useState(false);
  const [stopFocus, setStopFocus] = useState<{ id: string; seq: number } | null>(null);
  // True while the walk's origin is the phone's own location: only then does the Plan map keep that dot live.
  const [originIsHere, setOriginIsHere] = useState(false);
  const [remainingGeometry, setRemainingGeometry] = useState<Coordinates[]>([]);
  const [isOffRoute, setIsOffRoute] = useState(false);
  // Every write to "is the walker off route" goes through here, so the ref and
  // the rendered badge can never disagree.
  const markOffRoute = (next: boolean) => {
    isOffRouteRef.current = next;
    setIsOffRoute(next);
  };
  const [walkPhase, setWalkPhase] = useState<"idle" | "planned" | "walking">("idle");
  // A full mid-walk rebuild tears tracking down (phase -> idle) and resumes it when
  // the new plan lands; keeping the walk screen up meanwhile stops the layout from
  // flipping back to the form for the length of an ORS/Overpass request.
  const [rebuildingMidWalk, setRebuildingMidWalk] = useState(false);
  const walkMode = walkPhase === "walking" || rebuildingMidWalk;
  const [chatOpen, setChatOpen] = useState(false);
  // The chat's onBuild closure can be older than the walk it reports on (replies take many seconds).
  const walkPhaseRef = useRef(walkPhase);
  walkPhaseRef.current = walkPhase;
  // Back-alleys: the comfortable route that replaced the original before the walk started, and the original to go back to.
  const [comfort, setComfort] = useState<{ plan: WalkPlan; alleys: number; extraMin: number; original: { plan: WalkPlan; geometry: Coordinates[] } } | null>(null);
  const [comfortDebug, setComfortDebug] = useState<string | null>(null);
  const showPlanRef = useRef<((plan: WalkPlan, geometry: Coordinates[], keepViewport?: boolean) => void) | null>(null);
  // The planning form is hidden while walking; this opens it as a bottom sheet.
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  // Map controls that used to float over the map live in Details now.
  const asideRef = useRef<HTMLElement>(null);
  // The saved pick; without one the map opens on satellite.
  const [savedMapType, setSavedMapType] = useState<"map" | "satellite" | null>(null);
  const mapType = shownMapType(savedMapType);
  // The place layers: rated on by default, one saved choice each, the same while planning and walking.
  const [topRated, setTopRatedState] = useState(false);
  const [googleAll, setGoogleAllState] = useState(false);
  // Only a tap counts as the walker's own search.
  const [ratedTap, setRatedTap] = useState(0);
  const [ratedSearchSlot, setRatedSearchSlot] = useState<HTMLSpanElement | null>(null);
  useEffect(() => {
    setTopRatedState(loadLayer("rated"));
    setGoogleAllState(loadLayer("all"));
  }, []);
  const setRatedLayer = (on: boolean) => {
    setTopRatedState(on);
    saveLayer("rated", on);
    // "Places" needs the layer, so turning the layer off turns it off too (a pressed pill must be able to switch the layer off).
    if (!on && googleAll) {
      setGoogleAllState(false);
      saveLayer("all", false);
    }
    if (on) setRatedTap((n) => n + 1);
  };
  // "Places" (was "All from Google"): the same search, every place it returned. It needs the Google layer, so it turns that on too.
  const setGoogleAllLayer = (on: boolean) => {
    setGoogleAllState(on);
    saveLayer("all", on);
    // On a quiet idle Plan the saved "rated" is on but asleep: this tap is the walker's, so it wakes the layer.
    if (on && (!topRated || ratedQuiet)) setRatedLayer(true);
  };
  // The walk's full map: the sheet at its mini bar, no tab bar, and the browser's own full screen where there is one.
  const [walkMapFull, setWalkMapFull] = useState(false);
  const enterBrowserFullscreen = useBrowserFullscreen(walkMapFull, () => setWalkMapFull(false));
  const toggleWalkMapFull = (on: boolean) => {
    setWalkMapFull(on);
    if (on) enterBrowserFullscreen();
  };
  useBackToClose(walkMode && walkMapFull, () => setWalkMapFull(false), "traikeWalkMap");
  // "What's around" (R6-5): the full screen over the planner, or over the walk (places near the route, sheet at peek).
  const [chatFull, setChatFull] = useState(false);
  const [exploreOpen, setExploreOpen] = useState<false | "plan" | "walk">(false);
  const [topRatedNote, setTopRatedNote] = useState("");
  useEffect(() => {
    setSavedMapType(loadMapType());
  }, []);
  const setMapType = (type: "map" | "satellite") => {
    setSavedMapType(type);
    saveMapType(type);
  };
  // Back closes the walk's Details sheet; it must never leave a live walk.
  useBackToClose(walkMode && isDetailsOpen, () => setIsDetailsOpen(false), "traikeWalkDetails");
  // Neither does the full map: another screen, or Details over it, ends it.
  useEffect(() => {
    if (!walkMode || (view !== undefined && view !== "walk") || isDetailsOpen) setWalkMapFull(false);
  }, [walkMode, view, isDetailsOpen]);
  // Full-screen chat never outlives the screen it was opened on.
  useEffect(() => {
    setChatFull(false);
  }, [walkMode, view, exploreOpen, isDetailsOpen]);
  // Details always open at the top, whatever the panel was scrolled to before.
  useEffect(() => {
    if (isDetailsOpen && asideRef.current) asideRef.current.scrollTop = 0;
  }, [isDetailsOpen]);
  const openDetailsAtDisplay = () => {
    setIsDetailsOpen(true);
    window.setTimeout(() => document.getElementById("walk-details-display")?.scrollIntoView({ block: "start" }), 50);
  };
  // Live-walk instruments. Refs, not state: they are fed on every fix, and only
  // the numbers that reach the screen go through setState (once a second).
  const speedEstimatorRef = useRef<SpeedEstimator | null>(null);
  // The speed the walker sees (Doppler only, seconds); the estimator above is the sustained one for ETA and questions.
  const liveSpeedRef = useRef<LiveSpeed | null>(null);
  const paceAdvisorRef = useRef<PaceAdvisor | null>(null);
  // "You walk much faster than the plan assumes": asked once, answered with a tap (`PaceMismatchWatcher`).
  const paceMismatchRef = useRef<PaceMismatchWatcher | null>(null);
  // What the previous leg of this walk knew: "Keep 2 km/h" and the card cooldowns outlive a change of route.
  const paceCarryRef = useRef<{ mismatch: PaceMismatchWatcher | null; cardTimes: ReturnType<PaceAdvisor["cardTimes"]> | null }>({ mismatch: null, cardTimes: null });
  const [paceMismatchOffer, setPaceMismatchOffer] = useState<PaceMismatchOffer | null>(null);
  // Wall-clock moment the "plan at your real pace" card went up: it takes itself down after `ADVISOR_CARD_TTL_MS`.
  const paceMismatchShownAtRef = useRef<number | null>(null);
  // The "reached the end" card waits for `RouteEndDetector` (close to the end, a good fix, a few seconds).
  const routeEndRef = useRef(new RouteEndDetector());
  const [paceAdvisory, setPaceAdvisory] = useState<{
    kind: PaceAdvice;
    at: number;
  } | null>(null);
  const [walkStats, setWalkStats] = useState<WalkStatsData | null>(null);
  // A change of route starts a new leg whose clock and distance start at zero (its budget is "what was left").
  // The walk as a whole is these totals plus the live leg: the finish card, the saved run and the learned pace read them.
  const walkStatsRef = useRef<WalkStatsData | null>(null);
  // Stops the walker dropped from this walk (a "Skip" answer): discovery must not bring them back as filler.
  const droppedStopIdsRef = useRef<Set<string>>(new Set());
  const walkLegsBeforeRef = useRef({ minutes: 0, meters: 0 });
  // Minutes already spent against the *current leg's* budget before its first fix (only after "back to previous route").
  const legElapsedOffsetMinRef = useRef(0);
  // Wall-clock moment the whole walk began (not the current leg).
  const walkBeganAtRef = useRef<number | null>(null);
  // Timestamp (fix clock) of the first fix of this walk leg, for "elapsed".
  const firstFixAtRef = useRef<number | null>(null);
  /** Accuracy of every fix that reached the dot (fix clock), for the low-accuracy chip. */
  const accuracyHistoryRef = useRef<Array<{ t: number; acc: number }>>([]);
  // Automatic redraws, shortcut offers and stop arrivals wait for a few good fixes in a row.
  const goodFixStreakRef = useRef(new GoodFixStreak());
  // Fix clock vs wall clock: lets the ticker ask "what time is it on the fix
  // clock" between fixes without mixing the simulator's clock with Date.now().
  const lastFixWallRef = useRef<number>(0);
  // Where the last accepted fix matched onto the route.
  const matchedRef = useRef<{ segmentIndex: number; point: Coordinates } | null>(
    null,
  );
  // "Turn left, 80 m" while off route; null otherwise.
  const [offRouteHint, setOffRouteHint] = useState<{ kind: string; distanceM: number; bearing: number } | null>(null);
  // How far off, rounded to 10 m so the card's number does not flicker; and when the question was raised.
  const [offRouteMeters, setOffRouteMeters] = useState(0);
  const [deviationAskedAt, setDeviationAskedAt] = useState<number | null>(null);
  const [offRouteDismissed, setOffRouteDismissed] = useState(false);
  // Off the route for minutes: stop quietly showing a turn-back hint and ask whether to redraw from here.
  useEffect(() => {
    if (!isOffRoute || walkPhase !== "walking") return;
    const id = setInterval(() => {
      if (walkSettingsRef.current.deviationMode === "off") return;
      if (!isOffRouteRef.current || deviationConfirmationRef.current) return;
      // "I know where I'm going": never re-ask for this excursion.
      if (offRouteDismissedRef.current) return;
      askBeforeRedrawingRef.current?.();
    }, 4 * 60 * 1000);
    return () => clearInterval(id);
  }, [isOffRoute, walkPhase]);
  const askBeforeRedrawingRef = useRef<(() => void) | null>(null);
  // A local rejoin is being routed (the "Show way back" tap has a network call
  // behind it) / when the last one succeeded, on the fix clock.
  const [isFindingWayBack, setIsFindingWayBack] = useState(false);
  const rejoinInFlightRef = useRef(false);
  const lastLocalRejoinAtRef = useRef(Number.NEGATIVE_INFINITY);
  const isUnmountedRef = useRef(false);
  const [mapClickedCoords, setMapClickedCoords] = useState<Coordinates | null>(null);
  const [walkTrackingMessage, setWalkTrackingMessage] = useState<string | null>(null);
  // Where the GPS is in its lock-on, for the chip in the walk HUD; and how sure the dot is.
  const [gpsState, setGpsState] = useState<LocateState>("idle");
  const [currentAccuracyM, setCurrentAccuracyM] = useState<number | null>(null);
  // Which way the walker faces (smoothed GPS course, degrees clockwise from north): see `HeadingSmoother`.
  const headingSmootherRef = useRef(new HeadingSmoother());
  // The beam's heading as a store the marker turns from in the DOM (no planner render per compass tick): the phone's
  // compass while it is fresh, else the GPS course, nothing when there is neither. A simulated walk follows its path.
  const walkerHeading = useWalkerHeading({ active: walkMode, simulated: isSimulating });
  // The walked trail as the map gets it: a new array only when a point was added (or the phase changed), so the map's
  // polylines are updated in place and not rebuilt on every unrelated render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const walkedPath = useMemo(() => [...walkedTrackRef.current], [walkedVersion, walkPhase]);
  // What the map draws: the kept points plus the dot, so the gold line always meets it. New array per published fix only.
  const walkedDrawn = useMemo(() => withLiveTail(walkedPath, currentPosition, currentAccuracyM, trailFilterRef.current.tailAllowed(currentPosition, currentAccuracyM)), [walkedPath, currentPosition, currentAccuracyM]);
  const [attractionDistances, setAttractionDistances] = useState<Record<string, number>>({});
  const [stopMetersAhead, setStopMetersAhead] = useState<Record<string, number | null>>({});
  const routeAnchor =
    route?.orderedWaypoints[0]?.coordinates ?? route?.geometry[0];
  const {
    report: trailBriefing,
    isLoading: isTrailBriefingLoading,
    error: trailBriefingError,
  } = useTrailIntelligence(route, routeAnchor);
  const { center, zoom, clickMode, setClickMode, focusOn, focusTick } = useMapInteraction();

  // A walker who has gone clearly a different way is offered directions, never
  // an automatic re-plan. The machine runs on fix timestamps; `getOptionsContext`
  // reads the live walk at call time.
  const getOptionsContext = (): OptionsContext | null => {
    const fix = latestPaceUpdateRef.current;
    const input = walkInputRef.current;
    const discovery = discoveryRef.current;
    if (!fix || !input || !discovery) return null;
    const matched = matchedRef.current;
    const elapsedMin =
      legElapsedOffsetMinRef.current +
      (firstFixAtRef.current === null ? 0 : (fix.timestamp - firstFixAtRef.current) / 60_000);
    const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    return {
      origin: fix.currentPosition,
      // `/api/walk-options` needs an anchor: where the plan was heading, else where it began.
      endAnchor: input.endAnchor ?? walkStartPointRef.current,
      walked: walkedTrackRef.current,
      remainingMin: Math.max(
        MIN_REBUILD_MINUTES,
        input.availableMinutes - elapsedMin,
      ),
      speedMpm: 1000 / input.walkingPaceMinPerKm,
      // A satellite find is never a destination the app proposes.
      items: discovery.items().filter((i) => i.tier !== "detected"),
      excludeIds: new Set([...visited, ...discovery.offeredTwice()]),
      excludeCategories: planStateRef.current?.hard.excludedCategories,
      abandonedPlan: matched
        ? remainingRoute(walkGeometryRef.current, matched.segmentIndex, matched.point)
        : walkGeometryRef.current,
    };
  };
  const collapseFlow = useCollapseFlow({
    getContext: getOptionsContext,
    onShown: (options) =>
      discoveryRef.current?.markOffered([
        ...new Set(options.flatMap((o) => o.stops.map((s) => s.id))),
      ]),
    // Nothing to offer: no auto-pick. Only a walker who chose "redraw from here"
    // gets the old full re-plan; everyone else keeps the off-route card and the
    // route alone, as before the collapse existed.
    onNoOptions: () => {
      if (walkSettingsRef.current.deviationMode === "auto" && goodFixStreakRef.current.settled) runDeviationTriggeredRebuild();
    },
  });

  // Splice a new route in without re-planning (same steps as runLocalRejoin).
  const applySplicedRoute = (spliced: Coordinates[], atMs: number) => {
    if (walkTrackerRef.current === null) return;
    lastLocalRejoinAtRef.current = atMs;
    bankWalkedMeters();
    walkGeometryRef.current = spliced;
    lastSegmentIndexRef.current = 0; // not null: null searches the whole line and a loop matches its last leg
    matchedRef.current = { segmentIndex: 0, point: spliced[0] };
    setRemainingGeometry(spliced);
    walkTrackerRef.current.updateGeometry(spliced);
    discoveryRef.current?.setRoute(
      spliced,
      1000 / (walkInputRef.current?.walkingPaceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM),
      walkInputRef.current?.preferredCategories ?? [],
    );
    void discoveryRef.current?.ensureCovered(spliced, atMs);
  };
  const shortcut = useShortcutOffer({
    getContext: () => {
      const fix = latestPaceUpdateRef.current;
      const matched = matchedRef.current;
      const input = walkInputRef.current;
      if (walkTrackerRef.current === null || !fix || !matched || !input) return null;
      const geometry = walkGeometryRef.current;
      const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
      return {
        geometry,
        segmentIndex: matched.segmentIndex,
        matchedPoint: matched.point,
        position: fix.currentPosition,
        atMs: fix.timestamp,
        walkedM: progressAlong(geometry, matched.segmentIndex, matched.point).walkedM,
        stops: (walkPlanRef.current?.orderedAttractions ?? [])
          .filter((a) => !visited.has(a.id))
          .map((a) => ({ id: a.id, point: a.coordinates, label: a.name })),
        speedMps: 1000 / (60 * input.walkingPaceMinPerKm),
        blocked:
          isOffRouteRef.current ||
          rejoinInFlightRef.current ||
          collapseFlow.isCollapsed() ||
          deviationConfirmationRef.current ||
          !goodFixStreakRef.current.settled ||
          (cardVisibleRef.current && !shortcutOfferRef.current),
      };
    },
    onApply: applySplicedRoute,
  });
  const shortcutOfferRef = useRef(shortcut.offer);
  shortcutOfferRef.current = shortcut.offer;

  // Take the standing mid-walk question down, and disarm the timer that would
  // have answered it. Called on every walk teardown as well as on an answer:
  // a question about a walk that has ended has nothing left to act on.
  const clearPaceConfirmation = () => {
    if (paceConfirmTimeoutRef.current !== null) {
      clearTimeout(paceConfirmTimeoutRef.current);
      paceConfirmTimeoutRef.current = null;
    }
    setPaceConfirmation(null);
  };

  const clearDeviationConfirmation = () => {
    if (deviationConfirmTimeoutRef.current !== null) {
      clearTimeout(deviationConfirmTimeoutRef.current);
      deviationConfirmTimeoutRef.current = null;
    }
    deviationConfirmationRef.current = false;
    setDeviationConfirmation(false);
    setDeviationAskedAt(null);
  };

  // The fix clock's "now": the last fix's timestamp plus however much wall time
  // has passed since it arrived.
  const fixClockNow = (fixTimestamp: number) =>
    fixTimestamp + (Date.now() - lastFixWallRef.current);

  // The sustained speed (not the live cell), so a question asked at a red light does not send 0.
  const sustainedKmh = (): number | null => {
    const fix = latestPaceUpdateRef.current;
    return speedEstimatorRef.current?.current(fix ? fixClockNow(fix.timestamp) : Date.now()).kmh ?? null;
  };

  // The walker's pace over the last few minutes (min/km), for sizing a lengthen or shorten and for the
  // pace questions' numbers. Not the 4-second fix reading by itself: that one is null at a red light.
  const sustainedPace = (): number | null => {
    const fix = latestPaceUpdateRef.current;
    const now = fix ? fixClockNow(fix.timestamp) : Date.now();
    const speed = speedEstimatorRef.current?.current(now);
    return sustainedPaceMinPerKm({
      windowMinPerKm: paceAdvisorRef.current?.measuredPaceMinPerKm(now),
      smoothedKmh: speed?.kmh,
      smoothedState: speed?.state,
      shortMinPerKm: fix?.paceMinPerKm,
    });
  };

  const refreshWalkStats = () => {
    const fix = latestPaceUpdateRef.current;
    const input = walkInputRef.current;
    const matched = matchedRef.current;
    const firstFixAt = firstFixAtRef.current;
    if (!fix || !input || !matched || firstFixAt === null) return;

    const now = fixClockNow(fix.timestamp);
    const sustained = speedEstimatorRef.current?.current(now) ?? {
      kmh: null,
      state: "unknown" as const,
    };
    // The cell and the distance hold follow the live speed; with no (trusted) Doppler the sustained one, and with no
    // sustained one either, the speed from the dot's own positions.
    const stab = dotStabilizerRef.current;
    const speed = pickShownSpeed({
      live: liveSpeedRef.current?.current(now),
      sustained,
      position: stab.positionSpeed(now),
      dopplerTrusted: stab.dopplerTrusted(now),
      trending: stab.trending,
    });
    const projected = progressAlong(
      walkGeometryRef.current,
      matched.segmentIndex,
      matched.point,
    );
    // Standing still: hold the distance (and what is left) instead of letting GPS wobble move them.
    const walkedM = steadyWalkedM(walkStatsRef.current?.walkedM ?? null, projected.walkedM, speed.state);
    const remainingM = walkedM === projected.walkedM ? projected.remainingM : Math.max(0, projected.remainingM + projected.walkedM - walkedM);
    const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    const remainingVisitMin = (walkPlanRef.current?.orderedAttractions ?? [])
      .filter((a) => !visited.has(a.id))
      .reduce((sum, a) => sum + a.avgVisitMinutes, 0);
    const toFinish = timeToFinishMin({
      remainingM,
      kmh: sustained.kmh,
      plannedPace: input.walkingPaceMinPerKm,
      remainingVisitMin,
    });
    const elapsedMin = legElapsedOffsetMinRef.current + Math.max(0, (now - firstFixAt) / 60_000);
    const atRouteEnd = routeEndRef.current.update({
      remainingM,
      accuracyM: fix.accuracyMeters,
      atMs: fix.timestamp,
    });
    const stats: WalkStatsData = {
      kmh: speed.kmh,
      speedState: speed.state,
      speedApprox: speed.source === "position",
      lowAccuracy: isLowAccuracy(accuracyHistoryRef.current, now, gpsDebug.snapshot().provider, isSimulating),
      plannedPaceMinPerKm: input.walkingPaceMinPerKm,
      timeToFinishMin: toFinish,
      elapsedMin,
      overBudget: elapsedMin + toFinish > input.availableMinutes * 1.05,
      distanceToFinishKm: remainingM / 1000,
      walkedM,
      remainingM,
      allowedMin: input.availableMinutes,
      atRouteEnd,
    };
    walkStatsRef.current = stats;
    setWalkStats(stats);
  };

  // Minutes the current leg has run, on the fix clock (the simulator's runs 10x; the wall clock must not be mixed in).
  const legElapsedMin = (): number => {
    const fix = latestPaceUpdateRef.current;
    const first = firstFixAtRef.current;
    const raw = fix && first !== null ? Math.max(0, (fixClockNow(fix.timestamp) - first) / 60_000) : 0;
    return legElapsedOffsetMinRef.current + raw;
  };
  // The leg that is ending goes into the walk's totals; the next leg counts from zero again.
  const bankCurrentLeg = () => {
    const stats = walkStatsRef.current;
    if (stats) {
      walkLegsBeforeRef.current = {
        minutes: walkLegsBeforeRef.current.minutes + stats.elapsedMin,
        meters: walkLegsBeforeRef.current.meters + stats.walkedM,
      };
    }
    legElapsedOffsetMinRef.current = 0;
    // A reload's saved start belongs to the first leg only; every later leg starts at its own first fix.
    resumedStartRef.current = null;
  };
  // A splice replaces the line from the walker on, so distance along it starts again at zero: keep what was walked.
  const bankWalkedMeters = () => {
    const stats = walkStatsRef.current;
    if (stats) walkLegsBeforeRef.current.meters += stats.walkedM;
  };
  const walkTotals = () => ({
    minutes: walkLegsBeforeRef.current.minutes + (walkStats?.elapsedMin ?? 0),
    meters: walkLegsBeforeRef.current.meters + (walkStats?.walkedM ?? 0),
  });

  // Everything on the walk screen that runs on a schedule instead of per fix.
  const handleWalkTick = () => {
    const fix = latestPaceUpdateRef.current;
    if (!fix) return;
    const now = fixClockNow(fix.timestamp);

    const advisor = paceAdvisorRef.current;
    if (advisor) {
      const nearStop = isNearAnyStop(
        fix.currentPosition,
        walkPlanRef.current?.orderedAttractions ?? [],
        ADVISOR_STOP_QUIET_RADIUS_M,
      );
      const advice = advisor.evaluate(now, nearStop);
      // `at` is wall-clock on purpose: it times how long the card has been in
      // front of the walker, not a window of fixes — and the simulator's fix
      // clock runs 10x, which would take every card down after six seconds.
      if (advice) setPaceAdvisory({ kind: advice, at: Date.now() });
    }
    const mismatch = paceMismatchRef.current;
    if (mismatch) {
      const speed = speedEstimatorRef.current?.current(now);
      const offer = mismatch.update({ kmh: speed?.kmh ?? null, moving: speed?.state === "moving", atMs: now });
      if (offer) {
        paceMismatchShownAtRef.current = Date.now();
        setPaceMismatchOffer(offer);
      } else if (
        paceMismatchShownAtRef.current !== null &&
        Date.now() - paceMismatchShownAtRef.current > ADVISOR_CARD_TTL_MS
      ) {
        // Unanswered: the card goes (it must not stand in front of every other question for the whole walk),
        // and the watcher may ask again later as a new question.
        paceMismatchShownAtRef.current = null;
        mismatch.lapse(now);
        setPaceMismatchOffer(null);
      }
    }
    // An unanswered offer takes itself down; the next one is a fresh question.
    setPaceAdvisory((prev) =>
      prev && Date.now() - prev.at > ADVISOR_CARD_TTL_MS ? null : prev,
    );
    // A stalled GPS sends no fixes, so callout expiry cannot ride on them alone.
    const announcer = announcerRef.current;
    if (announcer) {
      const before = announcer.active();
      const after = announcer.expire(now);
      if (after.length !== before.length) setCallouts(after);
    }
    // Low-accuracy or missing fixes never reach feed(): the offer's TTL rides the clock.
    shortcut.expire();
    refreshWalkStats();
  };
  useWalkTicker(walkMode, handleWalkTick);
  useWakeLock(walkMode);

  const stopWalkTracking = () => {
    shortcut.clear();
    speedEstimatorRef.current = null;
    liveSpeedRef.current = null;
    // A card taken down by the route changing under it was not answered: the question stays open for the next leg.
    if (paceMismatchShownAtRef.current !== null) paceMismatchRef.current?.reopen();
    paceCarryRef.current = {
      mismatch: paceMismatchRef.current ?? paceCarryRef.current.mismatch,
      cardTimes: paceAdvisorRef.current?.cardTimes() ?? paceCarryRef.current.cardTimes,
    };
    paceAdvisorRef.current = null;
    paceMismatchRef.current = null;
    paceMismatchShownAtRef.current = null;
    setPaceMismatchOffer(null);
    firstFixAtRef.current = null;
    accuracyHistoryRef.current = [];
    matchedRef.current = null;
    routeEndRef.current.reset();
    setPaceAdvisory(null);
    setWalkStats(null);
    walkStatsRef.current = null;
    setOffRouteHint(null);
    offRouteDismissedRef.current = false;
    dismissalRef.current.clear();
    setOffRouteDismissed(false);
    setIsFindingWayBack(false);
    setIsDetailsOpen(false);
    setIsSimulatedStray(false);
    setSimulatedPaceDriftState(null);
    paceCheckerRef.current?.stop();
    paceCheckerRef.current = null;
    deviationMonitorRef.current = null;
    headingMonitorRef.current = null;
    walkTrackerRef.current?.stop();
    walkTrackerRef.current = null;
    walkRecorderRef.current?.stop();
    walkRecorderRef.current = null;
    lastGpsUpdateRef.current = 0;
    setIsRecording(false);
    setCurrentPosition(null);
    setCurrentAccuracyM(null);
    headingSmootherRef.current.reset();
    walkerHeading.setGps(null);
    setGpsState("idle");
    setRemainingGeometry([]);
    markOffRoute(false);
    setWalkPhase("idle");
    setWalkTrackingMessage(null);
    setAttractionDistances({});
    setStopMetersAhead({});
    setCallouts([]);
    setSelectedCallout(null);
    clearPaceConfirmation();
    clearDeviationConfirmation();
    // Drops the options sheet and ignores a `/api/walk-options` answer still in
    // flight: End walk or a re-plan must not be undone by a late response.
    collapseFlow.clear();
    setWhileHereNote(null);
  };

  // Ending the walk tears down everything scoped to *this walk*, not just the GPS
  // session: `stopWalkTracking` alone leaves the revert snapshot armed, so the
  // "back to previous route" button would still be sitting there afterwards and
  // would restart tracking on a walk the user had already ended.
  useEffect(() => {
    if (!startRequested) return;
    setStartRequested(false);
    handleStartWalk();
    // handleStartWalk is rebuilt every render; this fires once per request, after isSimulating settled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startRequested]);

  // Continue a walk saved on this device (after a reload): put its plan and visited stops back, then
  // start tracking on the next render, once the simulating flag has settled.
  const [resumeWith, setResumeWith] = useState<WalkPlan | null>(null);
  useEffect(() => {
    if (!resumeWith) return;
    const plan = resumeWith;
    setResumeWith(null);
    handleStartWalk(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeWith]);
  const resumeActiveWalk = (snapshot: ActiveWalkSnapshot) => {
    setIsSimulating(false);
    showPlan(snapshot.plan, snapshot.geometry, true);
    // Keep the walk's identity: its start time (so elapsed carries on), its saved row and its route rules.
    resumedStartRef.current = snapshot.startedAt;
    walkStartTimeRef.current = snapshot.startedAt;
    walkBeganAtRef.current = snapshot.walkBeganAt ?? snapshot.startedAt;
    walkStopsRef.current = new Map();
    noteWalkStops([...(snapshot.walkStops ?? []), ...snapshot.plan.orderedAttractions]);
    walkLegsBeforeRef.current = snapshot.legsBefore ?? { minutes: 0, meters: 0 };
    legElapsedOffsetMinRef.current = snapshot.legOffsetMin ?? 0;
    walkIdCacheRef.current = snapshot.walkId ?? null;
    savedWalkIdRef.current = snapshot.walkId ? Promise.resolve(snapshot.walkId) : null;
    routeRulesRef.current = snapshot.routeRules as AssistantBuild["routeRules"];
    walkInputRef.current = { ...snapshot.input, origin: snapshot.lastFix ?? snapshot.input.origin };
    planStateRef.current = snapshot.planState ?? seedPlanState(snapshot.plan, snapshot.input, snapshot.startedAt);
    const visits = new VisitTracker();
    snapshot.visitedIds.forEach((id) => visits.markVisited(id));
    visitTrackerRef.current = visits;
    setVisitedAttractionIds(snapshot.visitedIds);
    setResumeWith(snapshot.plan);
  };

  // A real walk is written to this device as it goes, so a reload can continue it; End walk clears it.
  const lastWalkSaveRef = useRef(0);
  const resumedStartRef = useRef<number | null>(null);
  const walkIdCacheRef = useRef<string | null>(null);
  // The compared build behind the walk on screen (only under ROUTE_TASTE_LEARN): finishing, dropping or reverting it is learned from.
  const choiceRefRef = useRef<string | null>(null);
  const persistWalk = () => {
    const plan = walkPlanRef.current;
    const input = walkInputRef.current;
    if (walkPhase !== "walking" || isSimulating || !plan || !input || walkGeometryRef.current.length < 2) return;
    lastWalkSaveRef.current = Date.now();
    void savedWalkIdRef.current?.then((id) => {
      walkIdCacheRef.current = id;
    });
    saveActiveWalk({
      plan,
      geometry: walkGeometryRef.current,
      input,
      visitedIds: [...(visitTrackerRef.current?.visitedIds ?? [])],
      startedAt: firstFixAtRef.current ?? resumedStartRef.current ?? Date.now(),
      lastFix: currentPosition,
      walkId: walkIdCacheRef.current,
      routeRules: routeRulesRef.current,
      // The walk's totals before this leg: a reload must not forget what earlier legs walked.
      walkBeganAt: walkBeganAtRef.current ?? undefined,
      legsBefore: { ...walkLegsBeforeRef.current },
      legOffsetMin: legElapsedOffsetMinRef.current,
      planState: planStateRef.current,
      walkStops: [...walkStopsRef.current.values()],
    });
  };
  useEffect(() => {
    persistWalk();
    // Re-save when the walk, its plan or its visited stops change; position alone is throttled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkPhase, walkPlan, visitedAttractionIds]);
  useEffect(() => {
    if (Date.now() - lastWalkSaveRef.current >= 15_000) persistWalk();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPosition]);

  // What the screens around the planner can read and ask: whether a walk is live, the settings, and two actions.
  useEffect(() => {
    bridge?.publish(
      {
        walkLive: walkMode,
        chatFull,
        mapFull: walkMode && walkMapFull,
        settings: walkSettings,
        signedIn: isSignedIn,
        // The Social tab badge counts friend requests and walk requests waiting for an answer.
        friendRequests: friendRequests + incomingPending(inbox.requests).length,
        walkRequests: inbox.requests,
        requestsAvailable: inbox.available,
        exploreAvailable: googleMap,
      },
      setWalkSettings,
      { walkAgain: walkAgainFromSaved, resumeWalk: resumeActiveWalk, planSharedWalk, refreshInbox: inbox.refresh, meetingChoices, addMeetingToWalk, planWithTheme, openExplore: () => setExploreOpen("plan") },
    );
    // The actions are rebuilt every render and always read the latest state; publishing them each render is the point.
  });

  // Walking now (friends): only when the flag is on and the walker chose an audience. The publisher decides what, if
  // anything, to send (nothing in the first 10 minutes or 800 m, nothing outside allowed zones); the position is
  // reduced to a ~1 km cell on the server and never stored. The chip is visible only while a cell is really shared.
  const [presenceAudience, setPresenceAudience] = useState<PresenceAudience>("off");
  const [presenceGhost, setPresenceGhost] = useState(false);
  const [presenceSharing, setPresenceSharing] = useState(false);
  const presenceRef = useRef<PresencePublisher | null>(null);
  const presenceLive = useRef({ position: null as Coordinates | null, accuracy: null as number | null, ghost: false, audience: "off" as PresenceAudience });
  const hiddenSinceRef = useRef<number | null>(null);
  useEffect(() => {
    presenceLive.current = { position: currentPosition, accuracy: currentAccuracyM, ghost: presenceGhost, audience: presenceAudience };
  });
  useEffect(() => {
    if (!walkMode || !isSignedIn || !presenceEnabled()) return;
    let live = true;
    void withWalkClient((c, uid) => getMyProfile(c, uid)).then((p) => {
      if (live) setPresenceAudience(p?.status === "ok" ? p.profile.presenceAudience : "off");
    });
    const publisher = new PresencePublisher();
    presenceRef.current = publisher;
    const startedAt = firstFixAtRef.current ?? resumedStartRef.current ?? Date.now();
    const onVisibility = () => {
      hiddenSinceRef.current = document.visibilityState === "hidden" ? (hiddenSinceRef.current ?? Date.now()) : null;
    };
    document.addEventListener("visibilitychange", onVisibility);
    const tick = () => {
      const s = presenceLive.current;
      void publisher
        .tick({
          walking: true,
          startedAtMs: firstFixAtRef.current ?? resumedStartRef.current ?? startedAt,
          startPoint: walkStartPointRef.current,
          position: s.position,
          accuracyM: s.accuracy,
          pageVisible: typeof document === "undefined" || document.visibilityState !== "hidden",
          hiddenSinceMs: hiddenSinceRef.current,
          ghost: s.ghost,
          audience: s.audience,
          zoneAllowed: s.position ? classifyPoint(s.position).status === "allowed" : false,
        })
        .then(() => live && setPresenceSharing(publisher.sharing));
    };
    const id = window.setInterval(tick, 20_000);
    return () => {
      live = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
      void publisher.clear();
      presenceRef.current = null;
      setPresenceSharing(false);
      setPresenceGhost(false);
    };
  }, [walkMode, isSignedIn]);

  // Give up on any mid-walk rebuild still in flight, and on a Sol build waiting behind it. A route the
  // walker is swapping to (End walk, a fresh Start, "Head back", "Back to previous route") must not be
  // overwritten later by an answer that was asked for before it, and the "update running" flag must
  // not outlive the request that raised it (its `finally` skips once the request id has moved on).
  const abandonMidWalkRebuild = () => {
    cancelBuildRef.current?.();
    buildWalkRequestIdRef.current += 1;
    midWalkRebuildInFlightRef.current = false;
    const queued = queuedMidWalkBuildRef.current;
    queuedMidWalkBuildRef.current = null;
    queued?.resolve(null);
    setIsWalkPlanLoading(false);
    setIsWalkPlanSlow(false);
    setRebuildingMidWalk(false);
  };

  const handleEndWalk = () => {
    clearActiveWalk();
    setFinishKeepWalking(false);
    resumedStartRef.current = null;
    walkIdCacheRef.current = null;
    let completed = false;
    if (walkMode) {
      // The whole walk, not just the leg since the last change of route.
      const totals = walkTotals();
      const planned = walkPlanRef.current?.orderedAttractions ?? [];
      const seen = visitTrackerRef.current?.visitedIds ?? new Set<string>();
      const visited = planned.filter((a) => seen.has(a.id)).length;
      // Confetti and "completed" only for a walk really walked, not one ended by hand after two minutes.
      completed = isRealCompletion({
        elapsedMin: totals.minutes,
        walkedM: totals.meters,
        plannedStops: planned.length,
        visitedStops: visited,
        atRouteEnd: walkStatsRef.current?.atRouteEnd === true,
        plannedM: walkLegsBeforeRef.current.meters + (walkPlanRef.current?.totalDistanceMeters ?? 0),
      });
      sendTasteEvent(choiceRefRef.current, completed ? "finished" : "dropped");
      choiceRefRef.current = null;
      setFinishData({
        stops: visited,
        plannedStops: planned.length,
        completed,
        elapsedMin: totals.minutes,
        walkedKm: totals.meters / 1000,
      });
    }
    // Ask after every walk, ended early too, when signed in (there is somewhere to put the answer)
    // and the walker has not switched the question off. Asked before the teardown below, while the plan is still readable.
    if (walkMode && isSignedIn && walkSettings.askStopFeedback) {
      noteWalkStops(walkPlanRef.current?.orderedAttractions ?? []);
      const seen = visitTrackerRef.current?.visitedIds ?? new Set<string>();
      // The stops the walker got to (whatever later changes of route did), and the one they were heading to.
      const current = walkPlanRef.current?.orderedAttractions.find((a) => !seen.has(a.id));
      const stops = [...walkStopsRef.current.values()].filter((a) => seen.has(a.id));
      if (current) stops.push(current);
      if (stops.length > 0) {
        setFeedbackAttractions(stops);
        // Rated: also the stop they were heading to. Remembered as walked: only the ones reached.
        setFeedbackVisitedIds([...seen]);
      }
    }
    walkStopsRef.current = new Map();

    finishCompanionWalk(completed);
    walkChat.reset();

    // Invalidate any in-flight (mid-walk) rebuild: its success and failure
    // paths both check the id before restarting tracking, and its `finally`
    // skips the loading flags once superseded.
    abandonMidWalkRebuild();
    stopWalkTracking();
    gpsDebug.reset();
    lastLocalRejoinAtRef.current = Number.NEGATIVE_INFINITY;
    setPreviousPlan(null);
    setPinnedTimeWarning(null);
    setLostStops([]);
    setPinnedAttractionIds([]);
    pinnedAttractionIdsRef.current = [];
    visitTrackerRef.current?.reset();
    setVisitedAttractionIds([]);
    replanTriggerRef.current = null;
    announcerRef.current = null;
    discoveryRef.current?.reset();
    collapseFlow.endWalk();
    shortcut.endWalk();
    walkedTrackRef.current = [];
    trailFilterRef.current.reset();
    dotStabilizerRef.current.reset();
    dotPendingRef.current = null;
    offRouteGateRef.current.reset();
    walkStartPointRef.current = null;
    walkLegsBeforeRef.current = { minutes: 0, meters: 0 };
    legElapsedOffsetMinRef.current = 0;
    walkBeganAtRef.current = null;
    droppedStopIdsRef.current = new Set();
    paceCarryRef.current = { mismatch: null, cardTimes: null };
    // Queued saved places belonged to that walk; the next one starts clean.
    setWishlist([]);
    // The ended walk is gone: the build form is usable again and the planner chat no longer edits a dead walk.
    resetPlan();
    // A clean slate: the chat that planned it starts over (it stays under "Chats") and its map pins go with it.
    setPreviewPlaces([]);
    setWalkPreview(null);
    setChatResetTick((n) => n + 1);
  };

  const resetPlan = () => {
    setWalkPlan(null);
    setVersions(emptyVersions());
    walkPlanRef.current = null;
    walkInputRef.current = null;
    setLastWalkInput(null);
    setWalkPlanError(null);
    clearRoute();
    clearWaypoints();
    planStateRef.current = null;
    statedBudgetRef.current = undefined;
    statedExcludedRef.current = [];
    appLoopRef.current = false;
  };

  // Full reset — the same teardown behind "Clear All" (advanced) and
  // "Start over" (simple view).
  const handleClearAll = () => {
    clearWaypoints();
    clearRoute();
    cancelSearch();
    handleEndWalk();
    walkRecorderRef.current?.clear();
    setRecordedPointCount(0);
  };

  // "Show on map" on a saved walk: straight lines between its stops at once, the walking route over them when ORS answers.
  const showWalkOnMap = (walk: SavedWalk | null) => {
    if (!walk) {
      setWalkPreview(null);
      return;
    }
    const path = previewPathOf(walk);
    if (path.length < 2) {
      focusOn(walk.start, 15);
      return;
    }
    const stopWaypoints: Waypoint[] = walk.stops.map((s, i) => ({
      id: `saved-${walk.id}-${i}`,
      name: `${i + 1}. ${s.name}`,
      coordinates: { lat: s.lat, lng: s.lng },
      required: true,
      isStart: i === 0,
      isEnd: i === walk.stops.length - 1,
    }));
    setWalkPreview({ id: walk.id, walk, title: walk.title, waypoints: stopWaypoints, path, geometry: path });
    calculateViaDirections(path.map((coordinates, i) => ({ id: `p${i}`, name: "", coordinates, required: true, isStart: i === 0, isEnd: i === path.length - 1 })))
      .then((r) => setWalkPreview((cur) => (cur?.id === walk.id ? { ...cur, geometry: r.geometry } : cur)))
      .catch(() => undefined); // keep the straight lines
  };

  // Draws a plan on the map and moves the walk into the "planned" phase. Shared by
  // the build path and the revert-to-previous-route path.
  // `keepViewport` is for mid-walk re-plans: the map is following the walker,
  // and re-centring on the first stop would yank it away from them.
  const showPlan = (
    plan: WalkPlan,
    geometry: Coordinates[],
    keepViewport = false,
  ) => {
    // A new plan always replaces a saved walk that was open on the map, or the new route would stay hidden behind it.
    setWalkPreview(null);
    setWalkPlan(plan);
    walkPlanRef.current = plan;
    if (walkBeganAtRef.current !== null) noteWalkStops(plan.orderedAttractions);
    // A rebuild mid-walk: the plan state follows the stops the walker is really on now.
    if (planStateRef.current) planStateRef.current = withStops(planStateRef.current, plan.orderedAttractions);
    setWalkPhase("planned");
    walkGeometryRef.current = geometry;
    setRemainingGeometry(geometry);
    markOffRoute(false);
    setWalkTrackingMessage(null);
    // The candidates are in the plan now — they get numbered waypoint markers
    // below, so the amber "not committed yet" pins would only duplicate them.
    setPreviewPlaces([]);
    // Show attraction markers on the map
    clearWaypoints();
    clearRoute();
    const attractionWaypoints: Waypoint[] = plan.orderedAttractions.map((a, i) => {
      // The walk's destination is not a visit: "Finish: <name>" with a flag, no number.
      const destination = a.tags?.destination === "1" && i === plan.orderedAttractions.length - 1;
      return {
        id: a.id,
        name: destination ? finishLabel(a.name, uiLang === "he" ? "he" : "en") : `${i + 1}. ${a.name}`,
        coordinates: a.coordinates,
        required: true,
        isStart: i === 0,
        isEnd: i === plan.orderedAttractions.length - 1,
        ...(destination ? { destination: true } : {}),
      };
    });
    // Set them directly: addWaypoint would mint fresh ids and drop the
    // required/isStart/isEnd flags, leaving the markers out of sync with
    // the route waypoints handed to applyRoute below.
    setWaypoints(attractionWaypoints);
    // If ORS returned geometry, show the route line on the map
    if (geometry.length > 0) {
      applyRoute({
        orderedWaypoints: attractionWaypoints,
        geometry,
        totalDistanceMeters: plan.totalDistanceMeters,
        totalDurationSeconds: plan.totalMinutes * 60,
        segments: [],
        warnings: [],
      });
    }
    if (plan.orderedAttractions[0] && !keepViewport) {
      // The whole walk in view (the route line, or the stops when there is no line), not one stop at zoom 14.
      const fit = geometry.length > 1 ? geometry : plan.orderedAttractions.map((a) => a.coordinates);
      const spread = fit.some((c) => c.lat !== fit[0].lat || c.lng !== fit[0].lng);
      if (spread) setPlanFit([...fit]);
      else focusOn(plan.orderedAttractions[0].coordinates, 15);
    }
  };

  showPlanRef.current = showPlan;

  // Keeps the walk on screen as a version (a pre-walk build, splice, removal or restore) and marks it current.
  // `inPlace`: the current walk only changed its line (the back-way swap, or back to the shorter way).
  const noteVersion = (inPlace = false) => {
    const plan = walkPlanRef.current;
    const input = walkInputRef.current;
    if (!plan || !input) return;
    const snap: PlanSnapshot = { plan, input, geometry: walkGeometryRef.current, startTime: walkStartTimeRef.current, routeRules: routeRulesRef.current, banked: { ...walkLegsBeforeRef.current } };
    const data = { snap, pins: pinnedAttractionIdsRef.current, saved: savedWalkIdRef.current };
    const entry = { key: versionKey(plan.orderedAttractions.map((a) => a.id), snap.geometry), stops: plan.orderedAttractions.length, minutes: plan.totalMinutes, data };
    setVersions((cur) => (inPlace ? replaceCurrentVersion(cur, entry) : recordVersion(cur, entry)));
  };
  // The list is for the walks before the walk: it goes when the walk starts, and with the plan (resetPlan).
  // Not on "idle": a pre-walk rebuild passes through it while the new walk is fetched.
  useEffect(() => {
    if (walkPhase === "walking") setVersions(emptyVersions());
  }, [walkPhase]);

  // One background look at a freshly built walk: how much of it runs on back-alleys, and (when the walker's level
  // allows and it is worth it) one alternative around them. Any failure leaves the original exactly as it is. The swap
  // happens only for this very plan, before the walk starts.
  const launchComfort = (plan: WalkPlan, input: WalkCompanionInput, requestId: number) => {
    setComfort(null);
    setComfortDebug(null);
    void checkComfort({
      plan,
      geometry: plan.geometry ?? [],
      prefs: readStreetPrefs(),
      availableMinutes: input.availableMinutes,
      paceMinPerKm: input.walkingPaceMinPerKm,
      nowMs: Date.now(),
    }).then((out) => {
      if (!out || isUnmountedRef.current) return;
      const fresh = canSwapNow({ launchedPlan: plan, currentPlan: walkPlanRef.current, phase: walkPhaseRef.current, requestId, currentRequestId: buildWalkRequestIdRef.current });
      if (!fresh) return;
      setComfortDebug(`back-ways ${Math.round(out.backWayM)} m (${Math.round(out.share * 100)}% of the route)`);
      if (!out.swap) return;
      const original = { plan, geometry: plan.geometry ?? [] };
      showPlanRef.current?.(out.swap.plan, out.swap.geometry, true);
      noteVersion(true);
      setComfort({ plan: out.swap.plan, alleys: out.swap.alleys, extraMin: out.swap.extraMin, original });
    });
  };

  // `autoResume` is set only by the pace-triggered rebuild below: after a slow-pace
  // re-plan we jump straight back into live tracking instead of dropping the walker
  // on the "planned" screen. User-initiated rebuilds keep the manual Start Walk step.
  // `keepAttractions` pins the rebuild to the POIs the walker is already heading to
  // instead of re-running discovery — again, automatic path only. `fillRemainingTime`
  // relaxes that to "keep these, then discover more" for user-named stops.
  // Route rules (no repeats, streets to avoid) the assistant gave this walk; the
  // automatic rebuilds that pin `keepAttractions` reuse them, a fresh manual
  // build drops them.
  const routeRulesRef = useRef<AssistantBuild["routeRules"]>(undefined);
  // Redraws the walk screen when the access chip changes the rules above.
  const [, setAccessRev] = useState(0);
  const turnAccessOff = (mode: Access, forget: boolean) => {
    const { access: _off, accessFrom: _from, presetAccess: _preset, ...rest } = (routeRulesRef.current ?? {}) as Record<string, unknown>;
    routeRulesRef.current = rest as AssistantBuild["routeRules"];
    turnOffActiveAccess();
    setAccessRev((n) => n + 1);
    const t = walkCopy.hud.sheet[uiLang === "he" ? "he" : "en"];
    setWalkNotice({ id: Date.now(), text: t.accessOffNotice[mode], tone: "ok" });
    if (forget) {
      void forgetAccessFacts(mode).then((done) => {
        if (!done) setWalkNotice({ id: Date.now(), text: t.accessForgetFailed, tone: "warn" });
      });
    }
  };

  // The saved_walks row of the walk on screen, so finishing it updates the same row.
  const savedWalkIdRef = useRef<Promise<string | null> | null>(null);
  const [walksVersion, setWalksVersion] = useState(0);
  const [sideTab, setSideTab] = useState<SideTab>("plan");
  // The shell's screen picks the side panel: Walks (and its Places segment), Social, or the planner itself.
  const [walksSegment, setWalksSegment] = useState<"history" | "saved">("history");
  useEffect(() => {
    if (!view) return;
    // Social is its own screen (the shell draws it); the planner behind it shows its plan panel.
    if (view === "walks") {
      setSideTab(walksTab === "places" ? "places" : "walks");
      if (walksTab === "saved" || walksTab === "history" || walksTab === undefined) setWalksSegment(walksTab === "saved" ? "saved" : "history");
    } else setSideTab("plan");
  }, [view, walksTab]);
  const chooseWalksTab = (tab: WalksTab) => {
    setSideTab(tab === "places" ? "places" : "walks");
    if (tab !== "places") setWalksSegment(tab);
    window.history.replaceState(null, "", `/app?view=walks&tab=${tab}`);
  };
  const walkParam = useSearchParams()?.get("walk") ?? null;
  const hubTab = view === "walks" || view === "social";
  const walksSummary = useWalksSummary(isSignedIn && view === "walks", walksVersion);
  // Walks is a sheet under a sunset band (round 13), not the sand-wall sidebar.
  const walksScreen = view === "walks";
  const [walksEmpty, setWalksEmpty] = useState(false);
  // The Walks tab opened over a live walk: the aside is hidden and the map column too, so it gets a column of its own.
  const walksDuringWalk = walksScreen && walkMode;
  // Plan and Walks sit under a painted band on one cream sheet (the live walk and the legacy hub tabs keep the old column).
  const bandScreen = walksScreen || (!walkMode && !hubTab);
  // Walk again, from wherever the walker is: find them, decide what to offer, and either just start or ask once.
  const [againFlow, setAgainFlow] = useState<{ walk: SavedWalk; here: Coordinates | null; decision: WalkAgainDecision } | null>(null);
  const [chatPrefill, setChatPrefill] = useState<{ text: string; tick: number } | null>(null);
  // Starting another walk over a live one replaces it: ask first, and end the live walk only on a yes.
  const confirmEndWalkThen = (go: () => void) => {
    const text = uiLang === "he" ? "לסיים את ההליכה הנוכחית ולהתחיל את זו?" : "End the current walk and start this one?";
    if (!window.confirm(text)) return;
    handleEndWalk();
    go();
  };
  const walkAgainFromSaved = (walk: SavedWalk) => {
    void (async () => {
      const here = await locateOnce(6000);
      const lastRun = walk.id && isSignedIn ? lastRunOf(await fetchRuns(walk.id)) : undefined;
      const decision = decideWalkAgain(walk, here, lastRun);
      if (!decision.chooser) runWalkAgain(walk, decision.primary, here);
      else setAgainFlow({ walk, here, decision });
    })();
  };
  // A friend's (or a public profile's) shared walk: same stops in the same order, starting from where I am (or its first stop).
  // Google stops arrive as a place id only and are looked up again here (nothing is stored).
  const planSharedWalk = (w: { title: string; stops: SavedStop[] }) => {
    onNavigate?.("plan");
    void resolveSharedStops(w.stops).then((stops) => {
      if (stops.length === 0) return;
      // The same chooser as any walk again: start, join, walk to it, or the same style here.
      const shared: SavedWalk = {
        id: "",
        title: w.title,
        status: "planned",
        areaLabel: null,
        start: { lat: stops[0].lat, lng: stops[0].lng },
        totalMin: stops.length * 45 + 120,
        distanceM: null,
        stops,
        params: { availableMinutes: stops.length * 45 + 120, walkingPaceMinPerKm: 15, radiusMeters: 3000 },
        visibility: "private",
        createdAt: "",
        completedAt: null,
      };
      walkAgainFromSaved(shared);
    });
  };
  const runWalkAgain = (walk: SavedWalk, option: WalkAgainOption, here: Coordinates | null) => {
    setAgainFlow(null);
    if (option.mode === "transit_to_start") {
      window.open(transitLinkTo(walk.start), "_blank", "noopener");
      return;
    }
    if (option.mode === "same_style_here" && isSignedIn) {
      setSideTab("plan");
      onNavigate?.("plan");
      const he = uiLang === "he";
      setChatPrefill({ text: he ? `כמו "${walk.title}" אבל כאן` : `Like "${walk.title}" but here`, tick: Date.now() });
      return;
    }
    if (option.mode === "reverse" && walk.id && isSignedIn) {
      // The other way round is a new, re-routed walk; once it exists, decide how to join it from here like any other.
      void requestVariant(walk.id, { kind: "reverse" }).then((answer) => {
        if (answer.ok) {
          setWalksVersion((v) => v + 1);
          walkAgainFromSaved(answer.walk);
        }
      });
      return;
    }
    const { input, attractions, routeRules } = rebuildFromSaved(walk);
    const sameAs = (a: Attraction, s: { lat: number; lng: number }) => a.coordinates.lat === s.lat && a.coordinates.lng === s.lng;
    let origin = input.origin;
    let stops = attractions;
    let fixedOrder = true;
    let minutes = input.availableMinutes;
    if (here && option.mode !== "start_now" && option.mode !== "original_start_no_location") {
      origin = here;
      if (option.mode === "walk_to_start") {
        const s = startAsStop(walk);
        stops = [{ id: `walk-again-start-${walk.id}`, name: s.name, coordinates: { lat: s.lat, lng: s.lng }, category: "landmark" as Attraction["category"], avgVisitMinutes: 0, tags: {} }, ...attractions];
        minutes += option.approachMin ?? 0;
      } else if (option.mode === "resume") {
        const picks = walk.stops
          .slice(option.nextStopIndex ?? 0)
          .map((st) => attractions.find((a) => sameAs(a, st)))
          .filter((a): a is Attraction => Boolean(a));
        if (picks.length > 0) stops = picks;
      } else if (option.mode === "join_nearest") {
        const picks = stopsForJoin(walk, here)
          .map((st) => attractions.find((a) => sameAs(a, st)))
          .filter((a): a is Attraction => Boolean(a));
        if (picks.length > 0) stops = picks;
      } else if (option.mode === "reroute_from_here" || option.mode === "same_style_here") {
        fixedOrder = false;
      }
    }
    setSideTab("plan");
    onNavigate?.("plan");
    // The saved rules come back with the walk (an empty set clears whatever the last build used).
    void handleBuildWalk({ ...input, origin, availableMinutes: minutes }, { keepAttractions: stops, fixedOrder, existingWalkId: walk.id || undefined, aiDecided: walk.id ? undefined : true, routeRules: routeRules as AssistantBuild["routeRules"], backfillGeometry: walk.id && !walk.geometry && mayBackfillGeometry(option.mode) ? walk : undefined });
  };
  // Phone only: hide the side panel so the map fills the screen.
  const [mapFull, setMapFull] = useState(false);
  // "Show me on the map" on the Plan map: one fix, a dot and a re-centre. It never moves the walk's start.
  const [finding, setFinding] = useState(false);
  const [findFailed, setFindFailed] = useState(false);
  const showMeOnMap = async () => {
    if (finding) return;
    setFinding(true);
    setFindFailed(false);
    const here = await locateOnce(8000);
    setFinding(false);
    if (!here) {
      setFindFailed(true);
      window.setTimeout(() => setFindFailed(false), 4000);
      return;
    }
    setCurrentPosition(here);
    focusOn(here, 15);
  };
  // The phone's Back closes the Plan's full map, as it does the walk's.
  useBackToClose(!walkMode && mapFull, () => setMapFull(false), "traikePlanMap");
  // The path the Plan map fits itself to after a build; a saved walk opened on the map takes the view over.
  const [planFit, setPlanFit] = useState<Coordinates[] | undefined>(undefined);
  useEffect(() => {
    if (walkPreview) setPlanFit(undefined);
  }, [walkPreview]);
  // Starting a walk puts the map back to the real plan. The preview survives the jump from Walks to the map screen (Close ends it).
  useEffect(() => {
    if (walkMode) setWalkPreview(null);
  }, [walkMode]);
  // Walk-together requests: polled every 30 s while visible (flag on, signed in, migration C applied).
  const inbox = useSocialInbox(isSignedIn);
  const meetNames = useMeetNames(inbox.requests);
  // Where the walker could meet someone: the next two stops of the plan (OSM or Google ones only) and the nearest
  // registered place around. A Google place is kept as its id; its label here is for this screen only.
  const meetingChoices = (): MeetChoice[] => {
    const choices: MeetChoice[] = [];
    const seen = new Set<string>();
    const add = (a: Attraction) => {
      const place = meetPlaceFromAttraction(a);
      if (place && !seen.has(place.ref)) {
        seen.add(place.ref);
        choices.push({ place, label: a.name });
      }
    };
    const visited = new Set(visitedAttractionIds);
    (walkPlanRef.current?.orderedAttractions ?? walkPlan?.orderedAttractions ?? []).filter((a) => !visited.has(a.id)).slice(0, 2).forEach(add);
    const here = currentPosition;
    const near = here
      ? (discoveryRef.current?.items() ?? [])
          .filter((i) => i.tier === "registered" && !seen.has(i.id))
          .sort((x, y) => haversineDistance(x.attraction.coordinates, here) - haversineDistance(y.attraction.coordinates, here))[0]
      : undefined;
    if (near) add(near.attraction);
    return choices;
  };
  const planWithTheme = (id: string) => setThemePreset((p) => ({ id, tick: (p?.tick ?? 0) + 1 }));
  const addMeetingToWalk = (place: MeetPlace) => {
    void (async () => {
      if (place.kind === "osm") {
        await addPlaceToLiveWalk({ id: place.ref, name: place.name, coordinates: { lat: place.lat, lng: place.lng }, category: "other", avgVisitMinutes: 15, tags: {} });
        return;
      }
      const found = (await resolvePlaces([place.ref])).get(place.ref);
      if (!found) {
        showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].gone, "warn");
        return;
      }
      await addPlaceToLiveWalk({
        id: `google-${place.ref}`,
        name: found.name,
        coordinates: { lat: found.lat, lng: found.lng },
        category: (found.category as Attraction["category"]) ?? "other",
        avgVisitMinutes: 15,
        tags: { placeId: place.ref },
      });
    })();
  };
  const [friendRequests, setFriendRequests] = useState(0);
  useEffect(() => {
    if (!isSignedIn || sideTab === "friends") return;
    void withWalkClient((c) => listFriends(c)).then((rows) =>
      setFriendRequests((rows ?? []).filter((f) => f.status === "pending" && f.incoming).length),
    );
  }, [isSignedIn, sideTab]);
  const [walkBookmarked, setWalkBookmarked] = useState(false);

  // The result line on the walk sheet (visible on a phone, unlike the Details log).
  const [walkNotice, setWalkNotice] = useState<(Omit<WalkNotice, "action"> & { undo?: boolean; onUndo?: () => void; placeIds?: string[]; dropIds?: string[]; snapshot?: PlanSnapshot | null }) | null>(null);
  const noticeSeqRef = useRef(0);
  // The Plan screen's own line (before the walk starts): what a stop removal did, with Undo when it changed the walk.
  const [planNotice, setPlanNotice] = useState<{ id: number; text: string; tone: "ok" | "warn"; onUndo?: () => void } | null>(null);
  useEffect(() => {
    if (!planNotice) return;
    const timer = window.setTimeout(() => setPlanNotice(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [planNotice]);
  const showWalkNotice = (text: string, tone: "ok" | "warn", undo = false, placeIds?: string[], dropIds?: string[], snapshot?: PlanSnapshot | null) => {
    noticeSeqRef.current += 1;
    setWalkNotice({ id: noticeSeqRef.current, text, tone, undo, placeIds, dropIds, snapshot });
  };
  useEffect(() => {
    if (!walkNotice) return;
    const timer = window.setTimeout(() => setWalkNotice(null), walkNotice.onUndo ? 10_000 : 8_000);
    return () => window.clearTimeout(timer);
  }, [walkNotice]);
  const reportReplanFailed = () => {
    setWalkTrackingMessage(walkCopy.rebuild[uiLang === "he" ? "he" : "en"].failed);
    showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].replanFailed, "warn");
  };

  const handleBuildWalk = async (
    input: WalkCompanionInput,
    options?: {
      autoResume?: boolean;
      /**
       * Whether an automatic rebuild ends in live tracking, or hands the walker
       * the new route to start themselves. Only read alongside `autoResume`,
       * and deliberately a second flag rather than just turning that one off:
       * everything else `autoResume` guards — the undo snapshot, the pins, the
       * visit history — still has to hold for a rebuild the walker didn't ask
       * for, or opting out of auto-resume would quietly plan stops they already
       * visited back into the route. Defaults to resuming.
       */
      resumeTracking?: boolean;
      keepAttractions?: Attraction[];
      /** Visit `keepAttractions` exactly in the given order instead of optimizing it. */
      fixedOrder?: boolean;
      /** The route the assistant already checked: shown as is (this build only, never on automatic rebuilds). */
      presetGeometry?: Coordinates[];
      presetAccess?: "stroller" | "wheelchair";
      /** Route rules from the assistant; remembered so automatic rebuilds keep them. */
      routeRules?: AssistantBuild["routeRules"];
      pinnedIds?: string[];
      /** The pins are the chat's checked stops (a fresh chat build): only a stop really dropped is worth the over-budget warning. */
      chatPins?: boolean;
      fillRemainingTime?: boolean;
      heading?: number;
      /** Walk again: this build is another run of an existing saved walk, not a new history entry. */
      existingWalkId?: string;
      /** The saved walk had no stored route: write this build's route onto it (a quiet no-op before the migration). */
      backfillGeometry?: SavedWalk;
      /** The stops were already chosen by the AI (the chat); skip the AI builder. */
      aiDecided?: boolean;
      /** A trigger fired this, not the walker: when an update is already running it is dropped without a word. */
      automatic?: boolean;
      /** Mid-walk: why the new route may not replace the walk (see `planRefusal`), or null. A refusal keeps the old route. */
      validate?: (plan: WalkPlan) => string | null;
    },
  ): Promise<WalkPlan | null> => {
    // One mid-walk rebuild at a time. The walk keeps running on its old route while a
    // rebuild is in flight, so a second request must not tear that down halfway:
    // automatic triggers simply fire again after their cooldown, but a route the
    // assistant built is the walker's own request, so the latest one waits its turn.
    if (options?.autoResume && midWalkRebuildInFlightRef.current) {
      if (!options.aiDecided) {
        // Something the walker tapped must not vanish without a word; a trigger simply fires again later.
        if (!options.automatic) showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].stillUpdating, "warn");
        return null;
      }
      return new Promise<WalkPlan | null>((resolve) => {
        queuedMidWalkBuildRef.current?.resolve(null);
        queuedMidWalkBuildRef.current = { input, options, resolve };
      });
    }
    if (!options?.autoResume) midWalkRebuildInFlightRef.current = false;
    const rulesBefore = routeRulesRef.current; // for the undo snapshot: the rules the current plan was built with
    if (options?.routeRules !== undefined) routeRulesRef.current = options.routeRules;
    else if (options?.keepAttractions === undefined) routeRulesRef.current = undefined;
    setActiveAccess((routeRulesRef.current as { access?: unknown } | undefined)?.access);
    // Snapshot what the walker is on now, so an automatic re-plan can be undone —
    // and so a failed re-plan can put them back instead of stranding them.
    const snapshot: PlanSnapshot | null =
      options?.autoResume && walkPlanRef.current && walkInputRef.current
        ? {
            plan: walkPlanRef.current,
            input: walkInputRef.current,
            geometry: walkGeometryRef.current,
            startTime: walkStartTimeRef.current,
            routeRules: rulesBefore,
            banked: { ...walkLegsBeforeRef.current },
          }
        : null;
    // Make before break: during a mid-walk rebuild nothing is torn down until the
    // server has answered with a usable route. GPS, stats, the deviation monitor and
    // the recorder keep running on the old route, so a failed or slow rebuild costs the
    // walker nothing. `commitSwap` is the one synchronous block that swaps the walk over.
    const commitSwap = () => {
      // Keep the *first* snapshot of a re-plan chain. A "+15 min" retry is another
      // automatic step on top of an already-adjusted plan, so overwriting here would
      // make "back to previous route" land on an intermediate auto-generated plan
      // instead of the route the walker deliberately started on. A user-initiated
      // build clears it below, which is where a genuinely new chain begins.
      if (snapshot) setPreviousPlan((prev) => prev ?? snapshot);
      // The leg that ends here is part of the walk: bank it before its stats go (and the reload's saved start is spent).
      if (snapshot) bankCurrentLeg();
      stopWalkTracking();
      walkInputRef.current = input;
      setLastWalkInput(input);
      walkStartTimeRef.current = Date.now();
      // The walker kept walking while the server answered: the dot stays at the latest fix, not where the request started.
      const hereNow = latestPaceUpdateRef.current?.currentPosition ?? input.origin;
      swapHereRef.current = hereNow;
      latestPaceUpdateRef.current = null;
      setPinnedTimeWarning(null);
      setCurrentPosition(hereNow);
      // The shown dot starts from where the walker is now; the stabilizer holds from here, not from the old route's spot.
      dotStabilizerRef.current.reset(hereNow);
      dotPendingRef.current = null;
    };
    if (snapshot) {
      midWalkRebuildInFlightRef.current = true;
      setRebuildingMidWalk(true);
    } else {
      commitSwap();
    }
    if (!options?.autoResume) {
      lastLocalRejoinAtRef.current = Number.NEGATIVE_INFINITY;
      setPreviousPlan(null);
      // A build the walker asked for starts a new walk, and a new walk has not
      // lost anything yet.
      setLostStops([]);
      setPinnedAttractionIds([]);
      pinnedAttractionIdsRef.current = [];
      visitTrackerRef.current?.reset();
      setVisitedAttractionIds([]);
      replanTriggerRef.current = null;
      announcerRef.current = null;
      discoveryRef.current?.reset();
      collapseFlow.endWalk();
      shortcut.endWalk();
      walkChat.reset();
      // A re-plan in the middle of a walk keeps the gray trail: it is still where the walker has been.
      if (walkPhase !== "walking") {
        walkedTrackRef.current = [];
        trailFilterRef.current.reset();
        dotStabilizerRef.current.reset();
    offRouteGateRef.current.reset();
      }
      walkStartPointRef.current = input.origin;
      walkLegsBeforeRef.current = { minutes: 0, meters: 0 };
      legElapsedOffsetMinRef.current = 0;
      walkBeganAtRef.current = null;
      droppedStopIdsRef.current = new Set();
      paceCarryRef.current = { mismatch: null, cardTimes: null };
    }

    // Attractions the walker already reached are done — never re-plan them back
    // into the route. If that empties the kept set, the API falls back to fresh
    // discovery, which is the right answer: nothing is left to keep.
    const visitedIds = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    const keepAttractions = options?.keepAttractions
      ? excludeVisited(options.keepAttractions, visitedIds)
      : undefined;
    // A pin on a visited stop has nothing left to enforce — drop it so it can't
    // make the plan infeasible or raise the "you won't reach it" prompt.
    const activePinnedIds = (options?.pinnedIds ?? []).filter(
      (id) => !visitedIds.has(id),
    );

    buildWalkRequestIdRef.current += 1;
    const requestId = buildWalkRequestIdRef.current;

    setWalkPlanError(null);
    if (!snapshot) setWalkPlan(null);
    setIsWalkPlanLoading(true);
    setIsWalkPlanSlow(false);

    let cancelled = false;
    const controller = new AbortController();
    cancelBuildRef.current = () => {
      cancelled = true;
      controller.abort();
    };
    const deadlineMs = snapshot ? MIDWALK_REBUILD_TIMEOUT_MS : WALK_PLAN_TIMEOUT_MS;
    let deadline = window.setTimeout(() => controller.abort(), deadlineMs);
    const slowNotice = window.setTimeout(() => {
      if (requestId === buildWalkRequestIdRef.current) {
        setIsWalkPlanSlow(true);
      }
    }, WALK_PLAN_SLOW_AFTER_MS);

    let built: WalkPlan | null = null;
    try {
      // The AI decides the stops and their order; the planner below only measures that walk.
      // Skipped for a replay of a saved walk and for a route the chat's AI already built.
      let aiStops: Attraction[] | undefined;
      let aiGeometry: Coordinates[] | undefined;
      if (!snapshot) choiceRefRef.current = null;
      if (isSignedIn && !options?.existingWalkId && !options?.presetGeometry && !options?.aiDecided && !options?.autoResume) {
        const chosenByWalker = !options?.autoResume && keepAttractions ? keepAttractions.map((a) => a.id) : [];
        const reason = options?.autoResume
          ? "re-plan in the middle of the walk: the walker is at the start point given, and the limits are what is left"
          : keepAttractions
            ? "the walker changed the stops of the walk; the listed stops are their choice"
            : "a new walk";
        const aiRes = await fetch("/api/ai-walk-plan", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin: input.origin,
            reason,
            availableMinutes: input.availableMinutes,
            walkingPaceMinPerKm: input.walkingPaceMinPerKm,
            radiusMeters: input.radiusMeters,
            maxEndDistanceMeters: input.maxEndDistanceFromOriginMeters,
            routeRules: routeRulesRef.current,
            keep: keepAttractions,
            pinnedIds: [...new Set([...activePinnedIds, ...chosenByWalker])],
            visitedIds: [...visitedIds],
            preferredCategories: input.preferredCategories,
            stopCount: promptStopCount ?? undefined,
            notableOnly: promptNotableOnly,
            heading: options?.heading,
            fillRemainingTime: options?.fillRemainingTime ?? false,
            streetLevel: readStreetPrefs().level,
            tastes: readTastes(),
            excludeCategories: planStateRef.current?.hard.excludedCategories,
            excludePlaceIds: planStateRef.current?.hard.excludedPlaces.flatMap((x) => (x.id ? [x.id, x.id.replace(/^google-/, "")] : [])),
          }),
        });
        const ai = (await aiRes.json().catch(() => ({}))) as { stops?: Attraction[]; geometry?: Coordinates[] | null; error?: string; choiceRef?: string };
        if (requestId !== buildWalkRequestIdRef.current) return null;
        if (!aiRes.ok || !ai.stops?.length) {
          if (snapshot) {
            reportReplanFailed(); // nothing was torn down: the walker is still on the old route
            return null;
          }
          // The AI itself failed (not sign-in, budget or bad input): the rule-based planner can still build the walk.
          if (aiRes.status < 500) {
            setWalkPlanError(ai.error ?? (uiLang === "he" ? "לא הצלחנו לבנות הליכה שמתאימה." : "The AI could not build a walk that fits."));
            return null;
          }
          // The AI used up the clock; the planner gets a fresh one.
          window.clearTimeout(deadline);
          deadline = window.setTimeout(() => controller.abort(), deadlineMs);
        } else {
          aiStops = ai.stops;
          aiGeometry = ai.geometry ?? undefined;
          if (!snapshot) choiceRefRef.current = typeof ai.choiceRef === "string" ? ai.choiceRef : null;
        }
      }
      const res = await fetch("/api/walk-plan", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          walkPlanRequestBody({
            input,
            options,
            keep: keepAttractions,
            aiStops,
            aiGeometry,
            routeRules: routeRulesRef.current as Record<string, unknown> | undefined,
            // Mid-walk a loop also means a different way back from the street just walked.
            noRepeat: options?.autoResume && planStateRef.current ? noRepeatFor(planStateRef.current) : undefined,
            avoidTrack: walkedTrackRef.current,
            activePinnedIds,
            visitedIds,
            droppedIds: droppedStopIdsRef.current,
            excludeCategories: planStateRef.current?.hard.excludedCategories,
            stopCount: promptStopCount,
            notableOnly: promptNotableOnly,
            learnPreferences: walkSettings.preferenceLearningEnabled,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
        ),
      });
      const data = (await res.json()) as WalkPlan & { error?: string; habitHints?: HabitHint[] };

      // Bail if a newer request has superseded this one
      if (requestId !== buildWalkRequestIdRef.current) return null;

      if (!res.ok || data.error) {
        // Tracking was already torn down for the rebuild. Dropping the walker
        // mid-walk because Overpass/ORS blipped is worse than keeping the route
        // they were on, so put it back and say so.
        if (snapshot) {
          reportReplanFailed();
        } else {
          setWalkPlanError(data.error ?? (uiLang === "he" ? "בניית ההליכה נכשלה." : "Failed to build walk plan."));
        }
      } else if (snapshot && (data.orderedAttractions.length === 0 || (data.geometry?.length ?? 0) < 2)) {
        // A route with no stops or no line would drop the walker out of the walk; keep the one they were on.
        reportReplanFailed();
      } else if (snapshot && options?.validate?.(data)) {
        // It breaks what the walker asked for (their time, a loop, a kind of place): keep their route and say why.
        showWalkNotice(options.validate(data) as string, "warn");
      } else {
        if (snapshot) commitSwap();
        showPlan(data, data.geometry ?? [], options?.autoResume === true);
        built = data;
        // Only a walk the walker asked for, before it starts, on a line the planner drew itself (see `comfortApplies`).
        if (comfortApplies({ midWalk: Boolean(snapshot), autoResume: options?.autoResume === true, existingWalkId: options?.existingWalkId, presetGeometry: options?.presetGeometry, aiDecided: options?.aiDecided === true, rules: routeRulesRef.current, plan: data })) {
          launchComfort(data, input, requestId);
        }
        if (options?.backfillGeometry && data.geometry && data.geometry.length >= 2) {
          const facts = geometryFacts(data.geometry);
          const walkId = options.backfillGeometry.id;
          const geometry = data.geometry;
          void withWalkClient(async (client) => (await import("@/lib/walks/saved-walks")).backfillWalkGeometry(client, walkId, geometry, facts.end, facts.isLoop));
        }
        // A walk the walker asked for is saved as "planned"; automatic rebuilds are the same walk.
        if (!options?.autoResume && isSignedIn && data.orderedAttractions.length > 0) {
          setWalkBookmarked(false);
          savedWalkIdRef.current = options?.existingWalkId
            ? Promise.resolve(options.existingWalkId)
            : saveBuiltWalk(
                newWalkFromPlan(input, data.orderedAttractions, data.totalMinutes, data.totalDistanceMeters, routeRulesRef.current as Record<string, unknown> | undefined, data.geometry),
              ).then((id) => {
                setWalksVersion((v) => v + 1);
                return id;
              });
        }
        if (!snapshot && !options?.autoResume) noteVersion();
        applyCompanionMemory((data as { companionMemory?: unknown }).companionMemory);
        setHabitHints(Array.isArray(data.habitHints) ? data.habitHints : []);

        // What this rebuild cost. Only on the automatic path — a snapshot is
        // exactly "there was a walk under way that this replaced", and a build
        // the walker asked for has no before to be missing anything from.
        if (snapshot) {
          setLostStops((prev) =>
            stopsLostInRebuild({
              alreadyLost: prev,
              before: snapshot.plan.orderedAttractions,
              requested: keepAttractions,
              after: data.orderedAttractions,
              // Re-read rather than reusing the set from before the request:
              // the walker kept walking while it was in flight.
              visitedIds:
                visitTrackerRef.current?.visitedIds ?? new Set<string>(),
            }),
          );
        }

        // A pinned stop is never dropped, so the plan can come back over budget.
        // Say so instead of failing quietly — the walker decides what to do.
        if (activePinnedIds.length > 0) {
          const droppedPins = data.droppedAttractions.filter((a) =>
            activePinnedIds.includes(a.id),
          );
          if ((!data.feasible && !options?.chatPins) || droppedPins.length > 0) {
            setPinnedTimeWarning(
              walkCopy.rebuild[uiLang === "he" ? "he" : "en"].pinnedWarning(Math.round(input.availableMinutes)),
            );
          }
        }

        // Pace-triggered rebuild: resume live tracking on the new route without
        // making the walker press "Start Walk" again. An over-budget plan caused
        // by a pin still resumes — the warning above is the user's decision point.
        if (
          options?.autoResume &&
          data.orderedAttractions.length > 0 &&
          (data.geometry?.length ?? 0) >= 2
        ) {
          if (options.resumeTracking === false) {
            // Opted out of auto-resume: the walk is already stopped and the new
            // plan is on screen, so all that's missing is telling the walker why
            // they're looking at it.
            setWalkTrackingMessage(walkCopy.rebuild[uiLang === "he" ? "he" : "en"].manualResume);
            showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].manualResume, "ok");
          } else {
            handleStartWalk(data);
          }
        }
      }
    } catch {
      if (requestId !== buildWalkRequestIdRef.current) return null;
      if (snapshot) {
        if (cancelled) setWalkTrackingMessage(walkCopy.rebuild[uiLang === "he" ? "he" : "en"].cancelled);
        else reportReplanFailed();
      } else {
        // Our own deadline firing and the network dropping are different
        // things, and telling them apart is the difference between "try again"
        // and "ask for less" — the second is the only one that helps here.
        setWalkPlanError(
          controller.signal.aborted
            ? uiLang === "he"
              ? "זה לקח יותר מדי זמן. נסו פחות עצירות."
              : WALK_PLAN_TIMEOUT_MESSAGE
            : uiLang === "he"
              ? "שגיאת רשת. נסו שוב."
              : "Network error. Please try again.",
        );
      }
    } finally {
      window.clearTimeout(deadline);
      window.clearTimeout(slowNotice);
      if (requestId === buildWalkRequestIdRef.current) {
        cancelBuildRef.current = null;
        setIsWalkPlanLoading(false);
        setIsWalkPlanSlow(false);
        setRebuildingMidWalk(false);
        if (snapshot) {
          midWalkRebuildInFlightRef.current = false;
          const queued = queuedMidWalkBuildRef.current;
          if (queued) {
            queuedMidWalkBuildRef.current = null;
            // Rebuild from where the walker is now, not where the chat answer was composed.
            const here = latestPaceUpdateRef.current?.currentPosition ?? matchedRef.current?.point;
            const input = here ? { ...queued.input, origin: here } : queued.input;
            void handleBuildWalk(input, queued.options).then(queued.resolve);
          }
        }
      }
    }
    return built;
  };

  // The rebuild a pace trigger asks for: re-time the walk the walker is already
  // on from where they are now, and drop them straight back into tracking.
  // Extracted from the PaceChecker callback so the "ask first" path can run
  // exactly the same rebuild once the walker says yes.
  //
  // The direction decides whether discovery runs. Behind plan, the answer is to
  // re-time what is left. Ahead of plan, the whole offer — in the banner and in
  // the setting's own wording — is another stop, and re-timing the same list
  // would have delivered nothing while telling the walker it had.
  // Where the walk actually is, in the shape every mid-walk rebuild builder
  // reads it. Null when there is nothing to rebuild — no input, or no live
  // tracker, since only rebuilding while the user is actually walking is
  // CRITICAL-2 and the tracker still being alive is how these closures read
  // that (they cannot see `walkPhase` from a render they did not participate in).
  const midWalkRebuildState = () => {
    const orig = walkInputRef.current;
    if (!orig) return null;
    if (walkTrackerRef.current === null) return null;
    const sustained = sustainedPace();
    return {
      originalInput: orig,
      // The leg's elapsed time on the fix clock: the wall clock would run 10x slow against the simulator's fixes.
      walkStartTime: 0,
      now: legElapsedMin() * 60_000,
      // Only a trustworthy fix (<=50 m, see `onPositionUpdate`) or the point
      // the walker matched onto the route — never a fix with a wide error
      // circle, which is how a rebuild once started 100 m from the walker.
      currentPosition:
        latestPaceUpdateRef.current?.currentPosition ??
        matchedRef.current?.point ??
        null,
      settings: walkSettingsRef.current,
      // Stops already reached are done: counting them let a last-stop drop pass and priced legs to them.
      currentAttractions: walkPlanRef.current?.orderedAttractions
        ? excludeVisited(walkPlanRef.current.orderedAttractions, visitTrackerRef.current?.visitedIds ?? new Set<string>())
        : undefined,
      pinnedIds: pinnedAttractionIdsRef.current,
      currentPaceMinPerKm: sustained,
      sizingPaceMinPerKm: sustained,
    };
  };

  // "Add a stop" buttons add a real place (best one ahead). Only the "ask" setting, or a walk
  // with nothing to offer, opens the chat. `askForStopRef` is assigned on every render.
  const askForStopRef = useRef<(() => void) | null>(null);
  const addStopViaChat = () => addStopFromOffer();

  // What a pace rebuild did, in one line on the walk sheet: the stops still ahead before and after. A route that came back
  // with the same stops after "shorter" (or "longer") says so, instead of looking like nothing happened.
  const stopsAheadIds = (): string[] => {
    const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    return (walkPlanRef.current?.orderedAttractions ?? []).filter((a) => !visited.has(a.id)).map((a) => a.id);
  };
  const announcePaceRebuild = (reason: ReplanReason, plan: WalkPlan | null, beforeIds: string[], removed?: { id: string; name: string; swapped: boolean }) => {
    if (!plan) return; // a failed or superseded rebuild has already said so
    const n = walkCopy.notice[uiLang === "he" ? "he" : "en"];
    const delta = plan.orderedAttractions.length - beforeIds.length;
    const minutes = Math.round(plan.totalMinutes);
    if (replanPaceDirection(reason) === "slow") {
      if (removed && !plan.orderedAttractions.some((a) => a.id === removed.id))
        showWalkNotice(removed.swapped ? n.shortenedSwapped(removed.name, minutes) : n.shortenedWithout(removed.name, minutes), "ok");
      else if (!removed && delta < 0) showWalkNotice(n.shortened(-delta, minutes), "ok");
      else showWalkNotice(n.noShorterRoute, "warn");
    } else if (delta > 0) {
      showWalkNotice(n.lengthened(delta, minutes), "ok");
    } else {
      showWalkNotice(n.nothingFit, "warn");
    }
  };

  const runPaceTriggeredRebuild = (reason: ReplanReason, automatic = false, sizingPaceMinPerKm?: number) => {
    const baseState = midWalkRebuildState();
    if (!baseState) return;
    // `sizingPaceMinPerKm`: the pace a card just promised ("Plan at 4.5 km/h"); otherwise what is measured.
    const state = sizingPaceMinPerKm !== undefined ? { ...baseState, sizingPaceMinPerKm } : baseState;
    const lastFix = latestPaceUpdateRef.current;
    const heading = lastFix
      ? headingMonitorRef.current?.recentHeading(lastFix.timestamp) ?? undefined
      : undefined;
    const beforeIds = stopsAheadIds();
    // The walker asked for less (not an automatic re-time): always take a stop away, or swap the last one for a nearer place.
    if (!automatic && replanPaceDirection(reason) === "slow" && state.currentAttractions && state.currentPosition) {
      const pace = state.sizingPaceMinPerKm ?? state.originalInput.walkingPaceMinPerKm;
      const pick = pickShortenStop(
        state.currentAttractions,
        state.currentPosition,
        state.originalInput.endAnchor ?? state.originalInput.origin,
        state.pinnedIds,
        pace,
        shortenTasteNow(state.currentAttractions),
      );
      if (pick) {
        const shorten = buildShortenRebuildRequest(state, pick);
        const options = pick.kind === "replace" && heading !== undefined ? { ...shorten.options, heading } : shorten.options;
        void handleBuildWalk(shorten.input, options).then((plan) => {
          // A failed swap keeps the old route (and the stop) as it was.
          const gone = plan !== null && !plan.orderedAttractions.some((a) => a.id === pick.stop.id);
          if (gone) {
            droppedStopIdsRef.current.add(pick.stop.id);
            pinnedAttractionIdsRef.current = pinnedAttractionIdsRef.current.filter((id) => id !== pick.stop.id);
          }
          announcePaceRebuild(reason, plan, beforeIds, { id: pick.stop.id, name: pick.stop.name, swapped: pick.kind === "replace" });
        });
        return;
      }
    }
    const { input, options } = buildPaceRebuildRequest(reason, state, heading);
    void handleBuildWalk(input, automatic ? { ...options, automatic } : options).then((plan) => announcePaceRebuild(reason, plan, beforeIds));
  };

  // The other answer to the slow-pace question: keep every stop and buy the
  // time to reach them at the pace the walker is actually managing.
  const runExtendedTimeRebuild = () => {
    const state = midWalkRebuildState();
    if (!state) return;
    const { input, options } = buildExtendedTimeRebuildRequest(state);
    void handleBuildWalk(input, options);
  };

  // A place the walker asked for from the chat stays pinned for the rest of the walk, like one added from a callout
  // (`addPlaceToLiveWalk`): the build pinned it for that build only, so the next shorten could drop it.
  const keepPinned = (ids: string[], plan: WalkPlan | null) => {
    if (!plan) return;
    const onWalk = ids.filter((id) => plan.orderedAttractions.some((a) => a.id === id));
    if (onWalk.length === 0) return;
    const next = [...new Set([...pinnedAttractionIdsRef.current, ...onWalk])];
    pinnedAttractionIdsRef.current = next;
    setPinnedAttractionIds(next);
  };

  // The assistant found a place and the walker tapped "Add": keep every stop,
  // pin the new one, and buy the time to reach all of them.
  const runAddPlaceRebuild = (name: string, coordinates: { lat: number; lng: number }) => {
    const state = midWalkRebuildState();
    if (!state) return;
    const id = chatPlaceId(coordinates);
    // The same place proposed twice must not go on the walk twice.
    if ((state.currentAttractions ?? []).some((a) => a.id === id)) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].added(name, 0), "ok");
      return;
    }
    const added = { id, name, coordinates, category: "other" as const, avgVisitMinutes: 20, tags: { name, asked: "1" } };
    const { input, options } = buildExtendedTimeRebuildRequest({
      ...state,
      currentAttractions: [...(state.currentAttractions ?? []), added],
      pinnedIds: [...state.pinnedIds, id],
    });
    // A chat edit can always be undone, even a second one in the same walk.
    const before = captureChatEditSnapshot();
    void handleBuildWalk(input, options).then((plan) => {
      keepPinned([id], plan);
      announceAdded(name, [id], plan, added.avgVisitMinutes, true, undefined, before);
    });
  };

  // After a rebuild that was meant to add one place: say what happened on the sheet.
  // A failed rebuild has already said so (reportReplanFailed), so `null` stays quiet here.
  // "+n min" is the place's own cost (detour + visit), not a difference of two clocks that
  // run at different paces. Undo is offered only when this add started the undo chain.
  const announceAdded = (name: string, ids: string[], plan: WalkPlan | null, extraMin: number, undoable: boolean, dropIds?: string[], snapshot?: PlanSnapshot | null) => {
    if (!plan) return;
    const t = walkCopy.notice[uiLang === "he" ? "he" : "en"];
    // Any of the places making it onto the walk counts; "nothing fit" is for none of them.
    const made = ids.filter((id) => plan.orderedAttractions.some((a) => a.id === id));
    if (made.length === 0) {
      showWalkNotice(t.nothingFit, "warn");
      return;
    }
    showWalkNotice(t.added(name, Math.round(extraMin)), "ok", undoable, ids, dropIds, snapshot);
  };

  // The walk exactly as it is now, built like the snapshot a rebuild takes: what a chat edit's Undo goes back to.
  const captureChatEditSnapshot = (): PlanSnapshot | null =>
    walkPlanRef.current && walkInputRef.current
      ? {
          plan: walkPlanRef.current,
          input: walkInputRef.current,
          geometry: walkGeometryRef.current,
          startTime: walkStartTimeRef.current,
          routeRules: routeRulesRef.current,
          banked: { ...walkLegsBeforeRef.current },
        }
      : null;

  // "Yes, add that place": the exact place, pinned, with the clock grown to fit. No discovery, no model.
  const addPlaceToLiveWalk = async (attraction: Attraction, detourMin?: number) => {
    const state = midWalkRebuildState();
    if (!state) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].gone, "warn");
      return;
    }
    // One update at a time: say so before pinning or marking anything, so a refused tap leaves no trace.
    if (midWalkRebuildInFlightRef.current) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].stillUpdating, "warn");
      return;
    }
    const undoable = previousPlan === null;
    const pinsBefore = pinnedAttractionIdsRef.current;
    discoveryRef.current?.setState(attraction.id, "added");
    const nextPinned = pinsBefore.includes(attraction.id) ? pinsBefore : [...pinsBefore, attraction.id];
    pinnedAttractionIdsRef.current = nextPinned;
    setPinnedAttractionIds(nextPinned);
    const { input, options } = buildAddPlaceRebuildRequest({ ...state, pinnedIds: nextPinned }, attraction);
    const requestBefore = buildWalkRequestIdRef.current;
    const plan = await handleBuildWalk(input, options);
    if (!plan) {
      // A build the walker asked for in the meantime owns the pins now: only undo our own change.
      if (buildWalkRequestIdRef.current === requestBefore + 1) {
        discoveryRef.current?.setState(attraction.id, "new");
        pinnedAttractionIdsRef.current = pinsBefore;
        setPinnedAttractionIds(pinsBefore);
      }
      return;
    }
    announceAdded(attraction.name, [attraction.id], plan, (detourMin ?? 0) + attraction.avgVisitMinutes, undoable);
  };

  // The best registered place ahead that the walker can still afford, or null.
  const pickBestAddItem = (radiusM?: number): DiscoveryItem | null => {
    const snap = getCompanionSnapshot();
    const discovery = discoveryRef.current;
    if (!snap || !discovery) return null;
    const pick = pickAddPlace(discovery.items(), {
      speedMpm: snap.tick.speedMpm,
      remainingWalkMin: snap.tick.remainingWalkMin,
      environment: snap.tick.environment,
      excludeIds: snap.tick.remainingStops.map((st) => st.id),
      excludeCategories: planStateRef.current?.hard.excludedCategories,
      // The same rules as the fast-pace offer: open, not a daylight place after dark, indoor in rain, a new kind.
      now: { ms: snap.tick.nowMs, position: snap.tick.position },
      precipProbabilityPct: companion.getConditions()?.precipProbabilityPct ?? null,
      avoidCategories: [...new Set(remainingAttractionsNow().map((st) => st.category))],
      ...(radiusM ? { within: { position: snap.tick.position, radiusM } } : {}),
    });
    return pick ? discovery.collection.items.get(pick.id) ?? null : null;
  };

  // The "Extend the hike" / "Add a stop" buttons: add a real place. Only the "ask" setting, or
  // a walk with nothing to offer, hands the choice to the chat.
  const addStopFromOffer = () => {
    if (walkSettingsRef.current.stopSuggestionMode === "ask") {
      askForStopRef.current?.();
      return;
    }
    const item = pickBestAddItem();
    if (item) void addPlaceToLiveWalk(item.attraction, item.detourMin);
    else askForStopRef.current?.();
  };

  // The keyword chat's "Add a stop": add the best place, else fill the time and say if nothing fit.
  // One place, or "nothing fits": never a rebuild that fills the time with whatever the planner likes.
  const addBestStop = async (radiusM?: number) => {
    const item = pickBestAddItem(radiusM);
    if (item) {
      void addPlaceToLiveWalk(item.attraction, item.detourMin);
      return;
    }
    // An update is running: that is the answer, not "nothing fits".
    showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"][midWalkRebuildInFlightRef.current ? "stillUpdating" : "nothingFit"], "warn");
  };

  // The walk after one chat change: skipped stops out, new places pinned in, the clock grown to fit. Shared by the
  // card's dry-run and the real build, so the preview is exactly the question the build asks.
  const prepareChangeRebuild = (
    state: NonNullable<ReturnType<typeof midWalkRebuildState>>,
    adds: Array<{ name: string; coordinates: { lat: number; lng: number }; category?: AttractionCategory; placeId?: string; googleType?: string }>,
    dropStopIds: string[],
    route?: ProposalRoute,
    fitMinutes?: number,
  ) => {
    const drop = new Set(dropStopIds);
    // A route card re-walks exactly its stops (a loop, or the stops the walk began with, which may be off it now).
    const ps = planStateRef.current;
    const routeStops = route?.stopIds.flatMap((id): Attraction[] => {
      const own = (state.currentAttractions ?? []).find((a) => a.id === id);
      if (own) return [own];
      // The stop as it was on the walk keeps its tags (its Google id); the plan state's baseline has none.
      const was = walkStopsRef.current.get(id) ?? ps?.baseline.find((x) => x.id === id);
      return was ? [{ ...was, avgVisitMinutes: 20, tags: { ...(was as Partial<Attraction>).tags, name: was.name } }] : [];
    });
    const base = routeStops ?? state.currentAttractions ?? [];
    const onWalk = new Set(base.map((a) => a.id));
    // Never add the same proposed place twice (ids are position based).
    const fresh = adds
      .map(({ name, coordinates, category, placeId, googleType }) => ({
        id: chatPlaceId(coordinates),
        name,
        coordinates,
        category: category ?? ("other" as const),
        avgVisitMinutes: 20,
        tags: { name, asked: "1", ...(placeId ? { placeId } : {}), ...googleKindTags(googleType) } as Record<string, string>,
      }))
      .filter((a, i, all) => !onWalk.has(a.id) && all.findIndex((b) => b.id === a.id) === i);
    const kept = base.filter((a) => !drop.has(a.id));
    // A place within 40 m of a stop that stays on the walk is that stop, not a new one (two markers for one place).
    const added = fresh.filter((a) => !kept.some((k) => haversineDistance(k.coordinates, a.coordinates) <= SAME_PLACE_M));
    const next = {
      ...state,
      currentAttractions: [...kept, ...added],
      // The stops of a route card are the walker's own choice: none is dropped to fit (the gate says when they do not).
      // Fitting to a stated time pins only what the walker asked to keep: everything else may be dropped to fit.
      pinnedIds:
        fitMinutes !== undefined
          ? [...new Set([...(ps?.hard.keepIds ?? []).filter((id) => kept.some((a) => a.id === id)), ...added.map((a) => a.id)])]
          : [...new Set([...state.pinnedIds.filter((id) => !drop.has(id)), ...(routeStops ? kept.map((a) => a.id) : []), ...added.map((a) => a.id)])],
    };
    // A time the walker stated is a hard limit: the planner gets that time, the clock is not grown to fit.
    const budget = fitMinutes ?? statedBudgetLeft();
    const request = budget !== undefined ? buildOptionRebuildRequest(next, next.currentAttractions, { minutesFromNow: budget }) : buildExtendedTimeRebuildRequest(next);
    // A loop (asked on this card or earlier) ends at the real start: the planner closes it with the walk home.
    const loop = route?.loop === true || ps?.hard.loop === true;
    // A loop the card offers is not in the walk's state yet: its dry run is asked and judged as if it were.
    const gate = ps && route?.loop === true && !ps.hard.loop ? applyOps(ps, [{ op: "set_loop", on: true }], Date.now()).state : ps;
    return { ...request, input: loop ? { ...request.input, maxEndDistanceFromOriginMeters: 0 } : request.input, added, drop, gate };
  };

  // What the walker has left, on the planner's own clock (planned pace + each stop's visit), so that a card's
  // "+12 min" compares two numbers measured the same way.
  const remainingBaseline = () => {
    const input = walkInputRef.current;
    const stats = walkStats;
    if (!input || !stats) return null;
    const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    const visits = excludeVisited(walkPlanRef.current?.orderedAttractions ?? [], visited).reduce((sum, a) => sum + a.avgVisitMinutes, 0);
    return {
      minutes: (stats.remainingM / 1000) * input.walkingPaceMinPerKm + visits,
      distM: stats.remainingM,
      allowedRemainingMin: statedBudgetLeft() ?? input.availableMinutes - stats.elapsedMin,
    };
  };

  const currentBasis = (state: NonNullable<ReturnType<typeof midWalkRebuildState>>): ProposalBasis => ({
    stopIds: stopsAheadIds(),
    planRev: buildWalkRequestIdRef.current,
    position: state.currentPosition ?? state.originalInput.origin,
    at: Date.now(),
  });

  // The latest card's dry run, kept so that approving builds exactly what the card showed.
  const proposalPreviewRef = useRef<{ key: string; plan: WalkPlan; basis: ProposalBasis; minDelta: number; placedIds: string[]; walked: Coordinates[] } | null>(null);

  // A fit card where no stop fits and the way back alone is over the time: going over then means heading back.
  const homeOnlyKeyRef = useRef<string | null>(null);

  // A dry-run /api/walk-plan for a card: nothing on screen or in the walk changes.
  const previewProposalRoute = async (
    action: Extract<ChatAction, { kind: "proposal" }>,
    signal: AbortSignal,
    soFar?: (preview: ProposalPreview) => void,
  ): Promise<ProposalPreview> => {
    const state = midWalkRebuildState();
    const baseline = remainingBaseline();
    if (!state || !baseline) throw new Error("no live walk");
    const fit = action.fitMinutes;
    const change = prepareChangeRebuild(state, action.adds, action.dropStopIds, action.route, fit);
    if (!action.route && action.adds.length > 0 && change.added.length === 0 && action.dropStopIds.length === 0) return { status: "present", name: action.adds[0].name };
    const visitedIds = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    const keep = change.options.keepAttractions ? excludeVisited(change.options.keepAttractions, visitedIds) : undefined;
    type DryRun = WalkPlan & { error?: string };
    // The street walked up to the question: what the new line is steered off, and judged against.
    const walked = [...walkedTrackRef.current];
    const dryRun = async (options: typeof change.options, stops: Attraction[] | undefined, minutes?: number): Promise<DryRun | null> => {
      const res = await fetch("/api/walk-plan", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          walkPlanRequestBody({
            input: minutes === undefined ? change.input : { ...change.input, availableMinutes: minutes },
            options,
            keep: stops,
            routeRules: routeRulesRef.current as Record<string, unknown> | undefined,
            noRepeat: change.gate ? noRepeatFor(change.gate) : undefined,
            avoidTrack: walked,
            activePinnedIds: (options.pinnedIds ?? []).filter((id) => !visitedIds.has(id)),
            visitedIds,
            droppedIds: new Set([...droppedStopIdsRef.current, ...action.dropStopIds]),
            excludeCategories: planStateRef.current?.hard.excludedCategories,
            stopCount: promptStopCount,
            notableOnly: promptNotableOnly,
            learnPreferences: false,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
        ),
      });
      const body = (await res.json().catch(() => null)) as DryRun | null;
      return res.ok && body && !body.error ? body : null;
    };
    const usable = (d: DryRun | null): d is DryRun => d !== null && d.orderedAttractions.length > 0 && (d.geometry?.length ?? 0) >= 2;
    // The card for one answered route. It also becomes what Approve builds.
    const cardFrom = (data: DryRun, closest: boolean, overshot: boolean): ProposalPreview => {
      // The card is the change: only the stops the walk had (minus its skips) and the adds the planner placed may stay.
      const kept = change.options.keepAttractions ?? [];
      const placedAdds = change.added.filter((a) => data.orderedAttractions.some((o) => o.id === a.id));
      const missing = change.added.filter((a) => !placedAdds.includes(a));
      if (change.added.length > 0 && placedAdds.length === 0) return { status: "nofit", name: missing[0].name };
      // Places filled in to use a stated time are part of that card.
      const filled = fit !== undefined ? data.orderedAttractions.filter((o) => !kept.some((a) => a.id === o.id) && !placedAdds.some((a) => a.id === o.id)) : [];
      const allowed = new Set([...kept, ...placedAdds, ...filled].map((a) => a.id));
      const onRoute = data.orderedAttractions.filter((a) => allowed.has(a.id));
      const stripped = onRoute.length !== data.orderedAttractions.length;
      // A stop the planner added on its own makes its line and clock wrong for this card: build the line again at approve.
      const plan: WalkPlan = stripped
        ? { ...data, orderedAttractions: onRoute, segments: data.segments.filter((sg) => allowed.has(sg.to.id)), geometry: undefined }
        : data;
      const dropNames = [
        ...(state.currentAttractions ?? []).filter((a) => action.dropStopIds.includes(a.id)).map((a) => a.name),
        ...(keep ?? []).filter((a) => !onRoute.some((o) => o.id === a.id)).map((a) => a.name),
      ];
      const numbers = previewFromPlan({
        planMinutes: data.totalMinutes,
        planDistM: data.totalDistanceMeters,
        baselineMin: baseline.minutes,
        baselineDistM: baseline.distM,
        nowMs: Date.now(),
        allowedRemainingMin: baseline.allowedRemainingMin,
      });
      proposalPreviewRef.current = { key: action.key, plan, basis: currentBasis(state), minDelta: numbers.minDelta, placedIds: placedAdds.map((a) => a.id), walked };
      // The gate: a route that breaks what the walker asked for gets no Approve, only an honest way out.
      const ps = planStateRef.current;
      const violations = change.gate ? validatePlan(data, change.gate, Date.now(), { droppedIds: action.dropStopIds, visitedIds: visitedIds, walked }) : [];
      if (ps && violations.length > 0) {
        const over = violations.some((v) => v.kind === "budget");
        const fix = over ? budgetRepair(onRoute.filter((a) => kept.some((k) => k.id === a.id)), ps, placedAdds.map((a) => a.id)) : null;
        return {
          status: "violates",
          violations,
          planMin: Math.round(data.totalMinutes),
          totalDistM: Math.round(data.totalDistanceMeters),
          endClock: endClock(Date.now(), data.totalMinutes),
          ...(fix ? { repair: { id: fix.id, name: fix.name } } : {}),
        };
      }
      const askedMin = fit ?? change.gate?.hard.budget?.minutes;
      return {
        ...numbers,
        ...(askedMin !== undefined ? { askedMin } : {}),
        ...(closest ? { closest } : {}),
        ...(overshot ? { overshot } : {}),
        ...(filled.length > 0 ? { filled: filled.map((a) => a.name) } : {}),
        placed: placedAdds.map((a) => a.name),
        unplaced: missing.map((a) => a.name),
        dropNames: [...new Set(dropNames)],
      };
    };
    let data = await dryRun(change.options, keep);
    let closest = false;
    let overshot = false;
    if (fit !== undefined && data) {
      // First the walk's own stops, trimmed to the time. Well short of it: the same again with the spare time filled.
      const first = usable(data) ? data : null;
      // Each later route may be slow: what is in hand is offered if the rest do not answer in time. A short one is
      // not yet "nothing else nearby", since the search is not over.
      if (first) soFar?.(cardFrom(first, first.totalMinutes < fit - fitTolerance(fit), true));
      let second: DryRun | null = null;
      if (!first || first.totalMinutes < fit - fitTolerance(fit)) {
        const own = first?.orderedAttractions ?? [];
        const filled = await dryRun({ ...change.options, fillRemainingTime: true, keepAttractions: own }, own);
        second = usable(filled) ? filled : null;
      }
      const candidates = [first, second].filter(usable);
      let picked = pickFit(candidates, fit);
      if (picked) soFar?.(cardFrom(picked.plan, picked.closest, picked.closest));
      // Over although asked for N: the way home came out longer than the planner allowed for. Ask for that much less.
      const over = picked ? picked.plan.totalMinutes - fit : 0;
      // Never under the planner's own floor.
      const less = Math.max(MIN_REBUILD_MINUTES, Math.floor(fit - over));
      if (over > BUDGET_SLACK_MIN && less < change.input.availableMinutes) {
        const shorter = await dryRun(change.options, keep, less);
        if (usable(shorter)) candidates.push(shorter);
        picked = pickFit(candidates, fit);
      }
      // Nothing fits (the planner is never asked for under its own floor, so an answer may still be over the time).
      if ((!picked || picked.plan.totalMinutes > fit + BUDGET_SLACK_MIN) && change.input.maxEndDistanceFromOriginMeters === 0) {
        const here = state.currentPosition ?? state.originalInput.origin;
        const start = planStateRef.current?.start ?? change.input.endAnchor ?? here;
        const homeMin = Math.round((haversineDistance(here, start) / 1000) * change.input.walkingPaceMinPerKm);
        if (homeMin > fit + BUDGET_SLACK_MIN) {
          homeOnlyKeyRef.current = action.key;
          return { status: "violates", violations: [{ kind: "budget", planMin: homeMin, limitMin: fit, homeOnly: true }], planMin: homeMin };
        }
      }
      data = picked?.plan ?? null;
      closest = picked?.closest === true;
      // Something nearby did come back, only too long: the card must not claim there is nowhere else.
      overshot = closest && candidates.some((c) => c.totalMinutes > fit + BUDGET_SLACK_MIN);
    }
    if (!usable(data)) return { status: "failed" };
    return cardFrom(data, closest, overshot);
  };

  // The card's אשר. "busy": an update is running, the card stays open. "recheck": the route changed since the
  // numbers were computed, so they are computed again and the walker confirms the new ones.
  const approveProposal = (action: Extract<ChatAction, { kind: "proposal" }>): "busy" | "recheck" | void => {
    const state = midWalkRebuildState();
    // The card's last line is what really happened, never just that it was tapped.
    const settle = (ok: boolean, note?: string) => walkChat.settle(action.key, { ok, note });
    if (!state) {
      settle(false);
      return;
    }
    if (midWalkRebuildInFlightRef.current) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].stillUpdating, "warn");
      return "busy";
    }
    // Head back is the way to the start now, never a new "short" walk with other stops.
    if (action.headBack || (action.fitMinutes !== undefined && homeOnlyKeyRef.current === action.key)) {
      void runHeadBack().then((done) => settle(done, done ? undefined : walkCopy.notice[uiLang === "he" ? "he" : "en"].noShorter));
      return;
    }
    // "Approve 69 min" on a card over the stated time: the walker drops their limit for this walk.
    if (action.relaxBudget) applyPlanOps([{ op: "relax", what: "budget" }]);
    // A loop the model offered (not in the walker's words) becomes the walk's constraint once approved.
    if (action.route?.loop && !planStateRef.current?.hard.loop) applyPlanOps([{ op: "set_loop", on: true }]);
    // "Approve anyway" on a card that walks a street twice: the loop stays, the different way back is given up.
    if (action.relaxNoRepeat) applyPlanOps([{ op: "relax", what: "no_repeat" }]);
    const stored = proposalPreviewRef.current?.key === action.key ? proposalPreviewRef.current : null;
    const verdict = stored ? basisCheck(stored.basis, currentBasis(state)) : null;
    if (stored && verdict === "replanned") {
      proposalPreviewRef.current = null;
      return "recheck";
    }
    runApplyChangesRebuild(
      action.adds,
      action.dropStopIds,
      stored
        ? { plan: stored.plan, minDelta: stored.minDelta, exactRoute: verdict === "fresh" && stored.plan.geometry !== undefined, placedIds: stored.placedIds, walked: stored.walked, at: stored.basis.at }
        : undefined,
      action.route,
      settle,
      action.fitMinutes,
    );
  };

  // Several chat proposals at once: drop the skipped stops, pin the new ones, one rebuild.
  // With the card's `preview` the build is that dry run's stops in its order (and its line, while the walker has not moved on).
  const runApplyChangesRebuild = (
    adds: Array<{ name: string; coordinates: { lat: number; lng: number }; category?: AttractionCategory; googleType?: string }>,
    dropStopIds: string[],
    preview?: { plan: WalkPlan; minDelta: number; exactRoute: boolean; placedIds?: string[]; walked?: Coordinates[]; at?: number },
    route?: ProposalRoute,
    onSettled?: (ok: boolean, note?: string) => void,
    fitMinutes?: number,
  ) => {
    const state = midWalkRebuildState();
    if (!state) {
      onSettled?.(false);
      return;
    }
    // Only the places the card's dry run placed are built, pinned and named in the notice.
    const placedAdds = preview?.placedIds ? adds.filter(({ coordinates }) => preview.placedIds!.includes(chatPlaceId(coordinates))) : adds;
    const { input: asked, options, added, drop } = prepareChangeRebuild(state, placedAdds, dropStopIds, route, fitMinutes);
    // A fitted card's stops were chosen for the time: a few seconds gone since must not make the planner drop one.
    const input = fitMinutes !== undefined && preview ? { ...asked, availableMinutes: Math.max(asked.availableMinutes, Math.ceil(preview.plan.totalMinutes)) } : asked;
    // One update at a time: say so before marking anything, so a refused tap leaves no trace.
    if (midWalkRebuildInFlightRef.current) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].stillUpdating, "warn");
      onSettled?.(false, walkCopy.notice[uiLang === "he" ? "he" : "en"].stillUpdating);
      return;
    }
    // Only the ids this change newly marks: undoing it forgets exactly those.
    const newlyDropped = dropStopIds.filter((id) => !droppedStopIdsRef.current.has(id));
    for (const id of dropStopIds) droppedStopIdsRef.current.add(id);
    const buildOptions = {
      ...(preview
        ? {
            ...options,
            keepAttractions: preview.plan.orderedAttractions,
            fixedOrder: true,
            // The card's stops were checked as a whole: the planner's own allowances must not drop one at approve.
            ...(fitMinutes !== undefined || input.maxEndDistanceFromOriginMeters === 0
              ? { pinnedIds: [...new Set([...(options.pinnedIds ?? []), ...preview.plan.orderedAttractions.map((a) => a.id)])] }
              : {}),
            ...(preview.exactRoute ? { presetGeometry: preview.plan.geometry ?? undefined } : {}),
          }
        : options),
      validate: (p: WalkPlan) => (refusal = planRefusal(p, dropStopIds, judged)),
    };
    // The card's own line is judged against the track it was drawn with (the walker has since walked along its start);
    // a line built again, against the track as it is now. A fitted card keeps the time left when it was shown.
    const judged = {
      walked: preview?.exactRoute ? preview.walked : [...walkedTrackRef.current],
      at: fitMinutes !== undefined ? preview?.at : undefined,
    };
    let refusal: string | null = null;
    const before = captureChatEditSnapshot();
    void handleBuildWalk(input, buildOptions).then((plan) => {
      onSettled?.(plan !== null, plan ? appliedNote(plan.totalMinutes, Date.now(), uiLang === "he" ? "he" : "en") : (refusal ?? undefined));
      keepPinned(added.map((a) => a.id), plan);
      if (added.length > 0) announceAdded(added.map((a) => a.name).join(", "), added.map((a) => a.id), plan, preview ? preview.minDelta : added.length * 20, true, newlyDropped, before);
      else if (plan && newlyDropped.length > 0) {
        const names = (state.currentAttractions ?? []).filter((a) => drop.has(a.id)).map((a) => a.name).join(", ");
        showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].removed(names), "ok", true, undefined, newlyDropped, before);
      }
    });
  };

  // --- Walk companion --------------------------------------------------------
  // One question slot for the whole walk: `useWalkCompanion` ticks, the arbiter
  // picks, `handleCompanionAnswer` runs the operator. The decisions are in
  // `lib/walk/companion/*`; this is only the wiring to the screen's refs.
  // The layout's lang as first rendered, before this component writes its own
  // answer to <html lang>; used only when the browser reports no language.
  const layoutLangRef = useRef<string | null>(
    typeof document !== "undefined" ? document.documentElement.lang : null,
  );
  const browserLang = useBrowserLang();
  const uiLang =
    walkSettings.uiLanguage !== "auto"
      ? walkSettings.uiLanguage
      : detectUiLang(
          layoutLangRef.current,
          browserLang,
        );
  // What every panel's error fallback needs: its language, whether a walk is live, and a way back (not on the walk's own screen).
  const guard = {
    lang: (uiLang === "he" ? "he" : "en") as "he" | "en",
    walkLive: walkMode,
    onBack: view === "walk" || !onNavigate ? undefined : () => onNavigate(walkMode ? "walk" : "home"),
  };
  useEffect(() => {
    document.documentElement.lang = uiLang;
    document.documentElement.dir = uiLang === "he" ? "rtl" : "ltr";
  }, [uiLang]);
  // Social layer: all no-ops unless NEXT_PUBLIC_SOCIAL=1 and the walker opted in.
  useSocialOptInSync(isSignedIn, walkSettingsLoaded, (optedIn) => {
    if (optedIn !== walkSettings.socialSharingEnabled) setWalkSettings({ socialSharingEnabled: optedIn });
  });
  const communityAggregates = useCommunityBadges(
    (walkPlan?.orderedAttractions ?? []).map((a) => a.id),
    walkSettings.socialSharingEnabled,
    isSignedIn,
  );
  const companionMemoryRef = useRef<CompanionMemoryWire | null>(null);
  const companionQuestionUpRef = useRef(false);
  const greenTrackerRef = useRef(new TowardGreenTracker());
  // Food/cafe dwells for the routine-habit model (kept in memory, only with consent).
  const foodDwellRef = useRef(new FoodDwellTracker());
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  useEffect(() => {
    setVoiceOn(readTtsOptIn());
    setVoiceSupported(ttsSupported());
  }, []);

  // Water / toilets near the route as the companion needs them, and the walker's place along it.
  const companionRouteState = () => {
    const discovery = discoveryRef.current;
    const matched = matchedRef.current;
    if (!discovery) return null;
    return {
      discovery,
      matched,
      walkerAlongM: matched ? discovery.alongM(matched.segmentIndex, matched.point) : null,
    };
  };

  // The stops still ahead, and when the walker reaches each (minutes from now): the metres the tracker already measures
  // along the route at the walker's pace, plus the visits before it. No routing call.
  const remainingAttractionsNow = (): Attraction[] => {
    const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    return (walkPlanRef.current?.orderedAttractions ?? []).filter((a) => !visited.has(a.id));
  };
  const stopArrivalsNow = (stops: Attraction[]): Record<string, number> => {
    const input = walkInputRef.current;
    const fix = latestPaceUpdateRef.current;
    if (!input || !fix) return {};
    const measured = sustainedPace();
    const pace = measured && measured >= 6 && measured <= 40 ? measured : input.walkingPaceMinPerKm;
    return arrivalMinutes(stops, stopMetersAhead, fix.currentPosition, pace);
  };
  // What a "shorten" leans on: sunset against the arrival times, and the walker's liked / refused kinds.
  const shortenTasteNow = (stops: Attraction[]) => {
    const fix = latestPaceUpdateRef.current;
    return {
      nowMs: fix?.timestamp,
      sunsetMs: fix ? sunsetMs(fix.timestamp, fix.currentPosition.lat, fix.currentPosition.lng) : null,
      arriveMinById: stopArrivalsNow(stops),
      preferred: walkInputRef.current?.preferredCategories ?? [],
      disliked: planStateRef.current?.hard.excludedCategories ?? [],
    };
  };

  // The places a fast walker may add: the best one for this walker, and the next ones only when close in value.
  // Only places discovery already loaded: no search. Open now, not day-only after dark, indoor in rain, a new kind.
  const fastAddOptionsNow = (): AddOffer[] => {
    const fix = latestPaceUpdateRef.current;
    const input = walkInputRef.current;
    const discovery = discoveryRef.current;
    if (!fix || !input || !discovery) return [];
    const stops = remainingAttractionsNow();
    // A fast walker covers a detour faster than the plan says: price it at the blend of both paces.
    const measured = sustainedPace();
    const speedMpm =
      measured && measured >= 6 && measured <= 40 ? 1000 / Math.sqrt(input.walkingPaceMinPerKm * measured) : 1000 / input.walkingPaceMinPerKm;
    return pickAddOptions(discovery.items(), {
      speedMpm,
      remainingWalkMin: walkStats?.timeToFinishMin ?? Math.max(0, input.availableMinutes - (walkStats?.elapsedMin ?? 0)),
      environment: discovery.environment,
      excludeIds: stops.map((st) => st.id),
      excludeCategories: planStateRef.current?.hard.excludedCategories,
      now: { ms: fix.timestamp, position: fix.currentPosition },
      precipProbabilityPct: companion.getConditions()?.precipProbabilityPct ?? null,
      avoidCategories: [...new Set(stops.map((st) => st.category))],
    });
  };

  const getCompanionSnapshot = (): CompanionSnapshot | null => {
    const fix = latestPaceUpdateRef.current;
    const input = walkInputRef.current;
    const route = companionRouteState();
    if (!fix || !input || !route || walkTrackerRef.current === null) return null;
    const { discovery, walkerAlongM } = route;
    const remainingAttractions = remainingAttractionsNow();
    const arrivals = stopArrivalsNow(remainingAttractions);
    const savings = stopSavingsM(remainingAttractions, fix.currentPosition, input.endAnchor ?? input.origin, input.walkingPaceMinPerKm);
    const remainingStops = remainingAttractions.map((a) => ({
      id: a.id,
      name: a.name,
      pinned: pinnedAttractionIdsRef.current.includes(a.id),
      category: a.category,
      dayOnly: isDayOnly(a),
      arriveMin: arrivals[a.id],
      savedM: savings[a.id],
    }));
    const speedMpm = 1000 / input.walkingPaceMinPerKm;
    const remainingWalkMin =
      walkStats?.timeToFinishMin ??
      Math.max(0, input.availableMinutes - (walkStats?.elapsedMin ?? 0));
    const environment = discovery.environment;
    const items = discovery.items();
    const measuredPace = sustainedPace();
    const fastOffers = paceAdvisory?.kind === "fast" ? fastAddOptionsNow() : [];
    // Ahead (+) or over (-) of the time the walker set, at their real speed: what the question's numbers are made of.
    const spareMin =
      walkStats && walkStats.timeToFinishMin !== null && input.availableMinutes > 0
        ? input.availableMinutes - walkStats.elapsedMin - walkStats.timeToFinishMin
        : null;
    const pace =
      paceAdvisory && measuredPace
        ? {
            advice: paceAdvisory.kind,
            currentPaceMinPerKm: measuredPace,
            plannedPaceMinPerKm: input.walkingPaceMinPerKm,
            spareMin,
          }
        : null;
    const heading = headingMonitorRef.current?.recentHeading(fix.timestamp) ?? null;
    const target = pickGreenTarget(items, fix.currentPosition, heading);
    const headingTowardM = greenTrackerRef.current.update(
      target ? { id: target.item.id, distanceM: target.distanceM } : null,
    );
    const blocked =
      (walkAlert !== null && alertBlocksCompanion(walkAlert.id)) ||
      collapseFlow.offer !== null ||
      collapseFlow.isCollapsed();
    const habitOn = walkSettingsRef.current.learningConsent === "granted";
    return {
      tick: {
        nowMs: fix.timestamp,
        position: fix.currentPosition,
        environment,
        speedMpm,
        remainingWalkMin,
        remainingStops,
        pace,
        addPlace: fastOffers[0] ?? null,
        addMore: fastOffers.slice(1),
        preferredCategories: input.preferredCategories,
        dislikedCategories: planStateRef.current?.hard.excludedCategories,
        amenities: [
          ...amenityItemsFromPlaces(discovery.amenities(), (p) => discovery.frameOf(p)),
          // Food/cafe places (routine questions and their "take me" answer), consent only.
          ...(habitOn ? foodAmenityItems(items) : []),
        ],
        habit: habitOn
          ? {
              habits: companionMemoryRef.current?.habits ?? [],
              timeZone: resolveTimeZone(
                fix.currentPosition,
                Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
              ),
              foodEvents: foodDwellRef.current.events,
              items,
            }
          : null,
        walkerAlongM,
        green: target
          ? { parkName: target.item.attraction.name, score: target.item.score, headingTowardM }
          : null,
      },
      ctx: {
        level: walkSettingsRef.current.calloutLevel,
        nearTurn: walkerAlongM !== null && discovery.isNearTurn(walkerAlongM),
        otherCardUp: blocked,
      },
    };
  };

  // Each rebuild takes its cap as an argument: a cap is one answer's, never state.
  const runCappedPaceRebuild = (reason: ReplanReason, capMin?: number) => {
    const state = midWalkRebuildState();
    if (!state) return;
    // A lengthen looks ahead of the walker, like "add a stop": never at places already walked past.
    const lastFix = latestPaceUpdateRef.current;
    const heading = lastFix ? headingMonitorRef.current?.recentHeading(lastFix.timestamp) ?? undefined : undefined;
    const { input, options } = buildPaceRebuildRequest(
      reason,
      capMin !== undefined ? { ...state, capMin } : state,
      heading,
    );
    const beforeIds = stopsAheadIds();
    void handleBuildWalk(input, options).then((plan) => announcePaceRebuild(reason, plan, beforeIds));
  };

  const runDropStopsRebuild = (dropStopIds: string[], capMin?: number, announceRemoval = false): Promise<WalkPlan | null> | undefined => {
    const state = midWalkRebuildState();
    if (!state) return;
    if (midWalkRebuildInFlightRef.current) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].stillUpdating, "warn");
      return;
    }
    const newlyDropped = dropStopIds.filter((id) => !droppedStopIdsRef.current.has(id));
    for (const id of dropStopIds) droppedStopIdsRef.current.add(id);
    const { input, options } = buildDropStopsRebuildRequest(state, dropStopIds, capMin);
    const before = announceRemoval ? captureChatEditSnapshot() : null;
    const names = (state.currentAttractions ?? []).filter((a) => dropStopIds.includes(a.id)).map((a) => a.name).join(", ");
    return handleBuildWalk(input, options).then((plan) => {
      if (announceRemoval && plan) showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].removed(names), "ok", true, undefined, newlyDropped, before);
      return plan;
    });
  };

  // "Continue, avoid alleys" (the sunset question): the rest of the walk from here without the daylight stops, then the
  // back-alley check on the new line with the night forced, because the walker asked for it. The check is the free one
  // (`/api/route-comfort`: Overpass and the router); the rebuild is `/api/walk-plan`. No model, no Google.
  const [litSwap, setLitSwap] = useState<{ plan: WalkPlan; extraMin: number; original: { plan: WalkPlan; geometry: Coordinates[] } } | null>(null);
  useEffect(() => {
    if (!litSwap) return;
    // The way back is for the moment after the swap: the walker moves on from the old line's start.
    const timer = window.setTimeout(() => setLitSwap(null), LIT_RESTORE_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [litSwap]);
  // Swap the line (and its plan) under the walker, as the way-back splice does: tracking keeps running.
  const applyLine = (plan: WalkPlan, geometry: Coordinates[]) => {
    applySplicedRoute(geometry, latestPaceUpdateRef.current?.timestamp ?? Date.now());
    walkPlanRef.current = plan;
    setWalkPlan(plan);
  };
  const runLitStreetsRebuild = (dropStopIds: string[]) => {
    setLitSwap(null);
    const state = midWalkRebuildState();
    const rebuilt = runDropStopsRebuild(dropStopIds);
    if (!state || !rebuilt) return;
    void rebuilt.then(async (plan) => {
      if (!plan || isUnmountedRef.current) return;
      const input = walkInputRef.current;
      const prefs = readStreetPrefs();
      const out = await checkComfort({
        plan,
        geometry: plan.geometry ?? [],
        // "Shortest" never detours, and this tap asks for a detour.
        prefs: prefs.level === "shortest" ? { ...prefs, level: DEFAULT_STREET_LEVEL } : prefs,
        availableMinutes: input?.availableMinutes ?? state.originalInput.availableMinutes,
        paceMinPerKm: input?.walkingPaceMinPerKm ?? state.originalInput.walkingPaceMinPerKm,
        nowMs: latestPaceUpdateRef.current?.timestamp ?? Date.now(),
        forceNight: true,
      });
      // Still the walk it was asked for, and still being walked.
      if (isUnmountedRef.current || walkPlanRef.current !== plan || walkTrackerRef.current === null) return;
      if (!out?.swap) {
        const lc = walkCopy.lit[uiLang === "he" ? "he" : "en"];
        showWalkNotice(out ? lc.none : lc.unchecked, "warn");
        return;
      }
      const original = { plan, geometry: plan.geometry ?? [] };
      applyLine(out.swap.plan, out.swap.geometry);
      setLitSwap({ plan: out.swap.plan, extraMin: out.swap.extraMin, original });
    });
  };

  // A direction the walker did not pick from the sheet: only used for "head
  // back" and "loop from here" answers, which name the theme themselves.
  const applyOfferedOption = (option: OfferedOption) => {
    const state = midWalkRebuildState();
    if (!state) return;
    collapseFlow.resolve();
    if (option.stops.length === 0) {
      startFromOptionRoute(option);
      return;
    }
    const { input, options } = buildOptionRebuildRequest(
      state,
      option.stops.map((s) => s.attraction),
    );
    void handleBuildWalk(input, options);
  };

  // The chat card's "head back": straight to the start from here, skipping the rest (the way home, not a new walk).
  const runHeadBack = async (): Promise<boolean> => {
    const ctx = getOptionsContext();
    let pick: OfferedOption | undefined;
    try {
      pick = ctx ? (await routeDirectionOptions(ctx, planHeadBackOption(ctx))).find((o) => o.theme === "back") : undefined;
    } catch {
      pick = undefined;
    }
    if (walkTrackerRef.current === null) return false;
    if (!pick) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].noShorter, "warn");
      return false;
    }
    applyOfferedOption(pick);
    return true;
  };

  // Falls back to the full options sheet when the theme cannot be routed.
  const runThemedOption = async (theme: OfferTheme) => {
    const ctx = getOptionsContext();
    const noShorter = () => showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].noShorter, "warn");
    if (!ctx) {
      if (theme === "short") noShorter();
      return;
    }
    let pick: OfferedOption | undefined;
    try {
      const built = planDirectionOptions(ctx).filter((o) => o.theme === theme);
      if (built.length > 0) {
        pick = (await routeDirectionOptions(ctx, built)).find((o) => o.theme === theme);
      }
    } catch {
      pick = undefined;
    }
    // "Head back" is a request, not a suggestion: with no shorter way inside the time left, the way straight back
    // is still offered (it may retrace the walker's steps; they asked to go back).
    if (!pick && theme === "short") {
      try {
        pick = (await routeDirectionOptions(ctx, planHeadBackOption(ctx))).find((o) => o.theme === "back");
      } catch {
        pick = undefined;
      }
    }
    if (walkTrackerRef.current === null) return;
    if (!pick) {
      // Head back: say so, instead of silently doing nothing.
      if (theme === "short") noShorter();
      else collapseFlow.offerDifferent();
      return;
    }
    discoveryRef.current?.markOffered(pick.stops.map((s) => s.id));
    applyOfferedOption(pick);
  };

  const runAmenityDetour = async (
    kind: AmenityKind,
    snap: CompanionSnapshot | null,
    preset?: AmenityItem,
  ) => {
    const fix = latestPaceUpdateRef.current;
    const matched = matchedRef.current;
    const discovery = discoveryRef.current;
    if (!snap || !fix || !matched || !discovery || walkTrackerRef.current === null) return;
    const pick = preset ? { item: preset } : amenityForAnswer(snap.tick, kind);
    const requestGeometry = walkGeometryRef.current;
    const spliced = pick
      ? await planAmenityDetour({
          geometry: requestGeometry,
          segmentIndex: matched.segmentIndex,
          position: fix.currentPosition,
          amenity: pick.item.coordinates,
          amenityAlongM: pick.item.alongM ?? null,
          walkerAlongM: snap.tick.walkerAlongM ?? 0,
        })
      : null;
    // The walk may have ended, or been re-planned, while this was in flight.
    if (walkTrackerRef.current === null || walkGeometryRef.current !== requestGeometry) return;
    if (!spliced) {
      setWalkTrackingMessage(companionText(uiLang, "notice.amenityFailed"));
      showWalkNotice(companionText(uiLang, "notice.amenityFailed"), "warn");
      return;
    }
    bankWalkedMeters();
    walkGeometryRef.current = spliced;
    lastSegmentIndexRef.current = 0; // not null: null searches the whole line and a loop matches its last leg
    matchedRef.current = { segmentIndex: 0, point: spliced[0] };
    setRemainingGeometry(spliced);
    walkTrackerRef.current.updateGeometry(spliced);
    discovery.setRoute(
      spliced,
      1000 / (walkInputRef.current?.walkingPaceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM),
      walkInputRef.current?.preferredCategories ?? [],
    );
    void discovery.ensureCovered(spliced, fix.timestamp);
  };

  // The walker's real speed becomes the plan's pace: every later projection, card and
  // rebuild then judges against it (fast and slow alike), so the same card does not repeat.
  const rebaselinePace = (minPerKm: number) => {
    const input = walkInputRef.current;
    if (!input || !Number.isFinite(minPerKm) || minPerKm < 6 || minPerKm > 40) return;
    walkInputRef.current = { ...input, walkingPaceMinPerKm: minPerKm };
    replanTriggerRef.current?.setPlannedPace(minPerKm);
    paceAdvisorRef.current?.setPlannedPace(minPerKm);
    paceMismatchRef.current?.setPlannedPace(minPerKm);
    paceMismatchShownAtRef.current = null;
    setPaceMismatchOffer(null);
    setPaceAdvisory(null);
    const kmh = Math.round((60 / minPerKm) * 10) / 10;
    showWalkNotice(
      uiLang === "he" ? `מתכננים לפי ${spd(kmh, "he")} מכאן` : `Planning at ${spd(kmh, "en")} from here`,
      "ok",
    );
  };

  // Minutes ahead (+) or over (-) of the walker's time, if the rest of the route is walked at `minPerKm`.
  const spareAtPace = (minPerKm: number): number | null => {
    const input = walkInputRef.current;
    if (!input || !walkStats || input.availableMinutes <= 0) return null;
    const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    const remainingVisitMin = (walkPlanRef.current?.orderedAttractions ?? [])
      .filter((a) => !visited.has(a.id))
      .reduce((sum, a) => sum + a.avgVisitMinutes, 0);
    return spareMinAtPace({
      availableMin: input.availableMinutes,
      elapsedMin: walkStats.elapsedMin,
      remainingM: walkStats.remainingM,
      remainingVisitMin,
      paceMinPerKm: minPerKm,
    });
  };

  // "Plan at X and lengthen": the walker's real pace becomes the plan's, and the time that frees up is filled.
  const planAtPaceAndLengthen = (minPerKm: number) => {
    rebaselinePace(minPerKm);
    runPaceTriggeredRebuild("sustained-fast-pace", false, minPerKm);
  };

  const handleCompanionAnswer = (answered: AnsweredQuestion, snap: CompanionSnapshot | null) => {
    const action = answered.action;
    switch (action.run) {
      case "none":
        return;
      case "pace-rebuild":
        runCappedPaceRebuild(action.reason, action.capMin);
        return;
      case "drop-stops":
        runDropStopsRebuild(action.dropStopIds, action.capMin);
        return;
      case "lit-streets-rebuild":
        runLitStreetsRebuild(action.dropStopIds);
        return;
      case "extended-time-rebuild":
        runExtendedTimeRebuild();
        return;
      case "walk-options-roundtrip":
        void runThemedOption(action.theme);
        return;
      case "amenity-detour":
        void runAmenityDetour(action.kind, snap);
        return;
      case "head-back":
        void runThemedOption("short");
        return;
      case "add-place": {
        const item = discoveryRef.current?.collection.items.get(action.placeId);
        if (item) void addPlaceToLiveWalk(item.attraction, item.detourMin);
        else showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].gone, "warn");
        return;
      }
      default: {
        const never: never = action;
        return never;
      }
    }
  };

  const companion = useWalkCompanion({
    active: walkPhase === "walking",
    lang: uiLang,
    voice: voiceOn,
    getSnapshot: getCompanionSnapshot,
    // A pace question asked here replaces the older pace card, not joins it.
    onShown: (cand) => {
      if (cand.kind === "pace-slow" || cand.kind === "pace-fast") setPaceAdvisory(null);
    },
    onAnswered: handleCompanionAnswer,
  });

  // "Forget everything" succeeded on the server: drop the in-memory copy too, so
  // the next walk end cannot write the old memory back.
  useEffect(() => {
    const onForgotten = () => {
      companionMemoryRef.current = null;
      companion.setPriors({});
      discoveryRef.current?.setMemory([], 0);
    };
    window.addEventListener(FORGOTTEN_EVENT, onForgotten);
    return () => window.removeEventListener(FORGOTTEN_EVENT, onForgotten);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyCompanionMemory = (raw: unknown) => {
    const wire = parseMemoryWire(raw);
    if (!wire) return;
    companionMemoryRef.current = wire;
    companion.setPriors(wire.priors);
    discoveryRef.current?.setMemory(wire.interactions, wire.sessionCount);
  };

  // At walk end: write the summary (consent-gated, needs a loaded memory so the
  // session clock and the pace history are real), then forget the walk.
  const finishCompanionWalk = (completed: boolean) => {
    const memory = companionMemoryRef.current;
    const discovery = discoveryRef.current;
    const input = walkInputRef.current;
    // Everything below describes the whole walk: the legs before the last change of route plus the live one.
    const totals = walkTotals();
    const walkBeganAt = walkBeganAtRef.current ?? walkStartTimeRef.current;
    if (walkMode && isSignedIn && totals.minutes >= 1) {
      // Saved places that were on this walk and visited get the "visited" mark (others are ignored).
      const seen = visitTrackerRef.current?.visitedIds ?? new Set<string>();
      const visitedStops = (walkPlanRef.current?.orderedAttractions ?? []).filter((a) => seen.has(a.id));
      if (visitedStops.length > 0) void markStopsVisited(stopsFromAttractions(visitedStops));
    }
    if (walkMode && isSignedIn && savedWalkIdRef.current && totals.minutes >= 1) {
      const row = savedWalkIdRef.current;
      // Ended before the last stop: remember the next one, so "continue where I stopped" can pick it up.
      const planned = walkPlanRef.current?.orderedAttractions ?? [];
      const seenIds = visitTrackerRef.current?.visitedIds ?? new Set<string>();
      const nextStop = planned.findIndex((a) => !seenIds.has(a.id));
      // A walk ended early keeps its status (its run and where it stopped are recorded below).
      const done = { ...(completed ? { status: "completed" as const } : {}), totalMin: totals.minutes, distanceM: totals.meters };
      void row
        .then(async (id) => {
          if (!id) return false;
          void recordRun(id, { startedAt: new Date(walkBeganAt).toISOString(), ...(nextStop >= 0 ? { lastStopIndex: nextStop } : { finishedAt: new Date().toISOString() }), minutes: done.totalMin, distanceM: done.distanceM });
          return updateWalk(id, done);
        })
        .then(() => setWalksVersion((v) => v + 1));
    }
    if (
      walkMode &&
      isSignedIn &&
      walkSettings.preferenceLearningEnabled &&
      memory &&
      discovery &&
      input &&
      totals.minutes >= 1
    ) {
      const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
      const stops = walkPlanRef.current?.orderedAttractions ?? [];
      const walkEndInput = buildWalkEndInput({
          learnPreferences: true,
          startedAtMs: walkBeganAt,
          // The time set for the whole walk: what earlier legs used plus what the last leg was given.
          plannedMin: walkLegsBeforeRef.current.minutes + input.availableMinutes,
          actualMin: totals.minutes,
          distanceM: totals.meters,
          environment: discovery.environment,
          stopsPlanned: stops.length,
          stopsVisited: stops.filter((a) => visited.has(a.id)).length,
          records: companion.records(),
          collapseCount: 0,
          items: discovery.items(),
          // The pace of the whole walk, not the last 4 seconds of GPS (which is null while standing at the end).
          paceMinPerKm: sustainedPace() ?? (totals.meters >= 300 ? totals.minutes / (totals.meters / 1000) : null),
          // Routine habits: local-time bins only, and only with the granted consent.
          habits:
            walkSettings.learningConsent === "granted"
              ? buildHabitWalkEnd({
                  startedAtMs: walkBeganAt,
                  actualMin: totals.minutes,
                  timeZone: resolveTimeZone(
                    latestPaceUpdateRef.current?.currentPosition ?? null,
                    Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
                  ),
                  records: companion.records(),
                  foodEvents: foodDwellRef.current.events,
                })
              : null,
        });
      void persistWalkEndFromBrowser(walkEndInput, memory.sessionCount, memory.paceByEnv);
      // LLM-written note for next time. Only with the consent from the first-run
      // screen; walk facts are numbers and enums, never coordinates or names.
      void fetch("/api/session-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learnPreferences: walkSettings.learningConsent === "granted",
          routine: walkSettings.learningConsent === "granted",
          uiLang,
          walkEnd: whitelistWalkEnd(walkEndInput as unknown as Record<string, unknown>),
          // Only real OSM ids leave the device; local memory keeps every key.
          poiKeys: cleanOsmPoiKeys((walkEndInput.interactions ?? []).map((i) => i.poiKey)),
        }),
      }).catch(() => undefined);
    }
    companion.reset();
    foodDwellRef.current.reset();
    companionMemoryRef.current = null;
    greenTrackerRef.current = new TowardGreenTracker();
  };

  // The rebuild an off-route trigger asks for: the same walk, redrawn to start
  // from wherever the walker actually is. Same guards as the pace rebuild, and
  // the same request-building helper underneath — see
  // `buildDeviationRebuildRequest` for why the two share it.
  const runDeviationTriggeredRebuild = (order?: "keep" | "reorder") => {
    const state = midWalkRebuildState();
    if (!state) return;
    // No explicit answer (an automatic rebuild): the walker's standing setting, else re-order as before.
    const keep = (order ?? (walkSettingsRef.current.routeOrderMode === "keep" ? "keep" : "reorder")) === "keep";
    const { input, options } = buildDeviationRebuildRequest(state, keep);
    void handleBuildWalk(input, order === undefined ? { ...options, automatic: true } : options);
  };
  // "Best route from here" / "Rebuild route from here": ask keep-or-re-order unless the walker's setting already says.
  const [routeOrderAsk, setRouteOrderAsk] = useState(false);
  const requestBestRoute = () => {
    const mode = walkSettingsRef.current.routeOrderMode;
    if (mode === "ask") setRouteOrderAsk(true);
    else runDeviationTriggeredRebuild(mode);
  };

  /**
   * Get a straying walker back onto the route they already have, without
   * re-planning anything: pick a couple of points ahead on the old route, ask
   * ORS for a street-following way to the better one, and splice it in front of
   * the rest of the route. Stops, their order and the GPS watch are untouched —
   * which is the point; `handleBuildWalk` would tear all three down.
   *
   * Never draws a straight line. If it cannot get a real street route (offline,
   * quota, implausible detour) it falls back to the full re-plan from here — the
   * second such failure collapses the walk into direction options instead. A
   * walker too far away for "back on the route" to be honest is, when the
   * rejoin was started automatically, left to the collapse (options after 60 s);
   * when they asked for it, they get the full re-plan from here.
   */
  const runLocalRejoin = async (auto = false, { manual = false }: { manual?: boolean } = {}): Promise<RejoinOutcome> => {
    const fix = latestPaceUpdateRef.current;
    const matched = matchedRef.current;
    const geometry = walkGeometryRef.current;
    const n = walkCopy.notice[uiLang === "he" ? "he" : "en"];
    // Every outcome that draws nothing says why on the walk sheet; a preview build also names the outcome.
    const say = (outcome: RejoinOutcome, text: string, tone: "ok" | "warn" = "warn"): RejoinOutcome => {
      showWalkNotice(withOutcomeTag(text, outcome, process.env.NEXT_PUBLIC_VERCEL_ENV === "preview"), tone);
      return outcome;
    };
    if (walkTrackerRef.current === null) return "ended";
    const blocked = rejoinBlock({
      manual,
      inFlight: rejoinInFlightRef.current,
      collapsed: collapseFlow.isCollapsed(),
      fixStale: !fix || Date.now() - lastFixWallRef.current > STALE_FIX_MS,
      sinceLastRejoinMs: fix ? fix.timestamp - lastLocalRejoinAtRef.current : Number.POSITIVE_INFINITY,
      unsettled: !goodFixStreakRef.current.settled,
    });
    if (blocked === "busy") return manual ? say("busy", n.wayBackBusy) : "busy";
    if (blocked === "stale") return say("stale", n.wayBackStale);
    if (blocked !== null) return blocked; // cooldown, collapsing: only an automatic attempt stands aside silently
    // The walker asked for this, so direction options still being fetched give way to it.
    if (manual && collapseFlow.isCollapsed()) collapseFlow.clear();
    // No street way back: the second such failure collapses into direction options, else a full re-plan.
    const rejoinFailed = (): RejoinOutcome => {
      if (fix && collapseFlow.rejoinFailed(fix.timestamp)) return say("failed", n.wayBackFailedOptions);
      runDeviationTriggeredRebuild();
      return say("rebuilding", n.wayBackFailedRebuild);
    };
    if (!fix || !matched || geometry.length < 2) {
      runDeviationTriggeredRebuild();
      return say("rebuilding", n.wayBackRebuild);
    }
    const from = fix.currentPosition;
    if (haversineDistance(from, matched.point) > LOCAL_REJOIN_MAX_DEVIATION_M) {
      if (auto && collapseFlow.canCollapse(fix.timestamp)) return "collapsing";
      runDeviationTriggeredRebuild();
      return say("rebuilding", n.wayBackFarRebuild);
    }

    const visited = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    const stopsAhead = (walkPlanRef.current?.orderedAttractions ?? [])
      .filter((a) => !visited.has(a.id))
      .map((a) => a.coordinates);
    const candidates = rejoinCandidates(
      from,
      geometry,
      matched.segmentIndex,
      nextStopAlongM(geometry, matched.segmentIndex, matched.point, stopsAhead),
    );
    if (candidates.length === 0) return rejoinFailed();

    rejoinInFlightRef.current = true;
    setIsFindingWayBack(true);
    const requestGeometry = geometry;
    try {
      const res = await fetch("/api/reroute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, candidates: candidates.map((c) => c.point), why: "off_route", ...accessBody() }),
      });
      const data = (await res.json()) as {
        geometry?: Coordinates[];
        candidateIndex?: number;
      };
      const candidate = candidates[data.candidateIndex ?? -1];
      // The walk may have ended, or been re-planned, while this was in flight.
      if (walkTrackerRef.current === null || walkGeometryRef.current !== requestGeometry) {
        return "ended";
      }
      if (!res.ok || !candidate || !data.geometry || data.geometry.length < 2) {
        return rejoinFailed();
      }

      const spliced = spliceRoute(requestGeometry, candidate, data.geometry);
      lastLocalRejoinAtRef.current = fix.timestamp;
      bankWalkedMeters();
      walkGeometryRef.current = spliced;
      lastSegmentIndexRef.current = 0; // not null: null searches the whole line and a loop matches its last leg
      matchedRef.current = { segmentIndex: 0, point: spliced[0] };
      setRemainingGeometry(spliced);
      walkTrackerRef.current.updateGeometry(spliced);
      // A new routeVersion: re-frame the collection locally. It is scanned again
      // only for a stretch the old scan did not cover (usually none: 0 requests).
      discoveryRef.current?.setRoute(
        spliced,
        1000 / (walkInputRef.current?.walkingPaceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM),
        walkInputRef.current?.preferredCategories ?? [],
      );
      void discoveryRef.current?.ensureCovered(spliced, fix.timestamp);
      // The excursion is answered. The walker is usually still off the old road (the line starts where the
      // router snapped them, not at their feet), so without this the same card would stay up and a drawn
      // line would look like nothing happened. It re-arms once they are back on a line, as after "I know where I'm going".
      collapseFlow.rejoinSucceeded(fix.timestamp);
      dismissalRef.current.dismiss({ atMs: fix.timestamp, deviationM: lastDeviationRef.current.deviationM });
      offRouteDismissedRef.current = true;
      setOffRouteDismissed(true);
      const connectorM = Math.max(10, Math.round(pathLengthM(data.geometry) / 10) * 10);
      const walkToRoadFirst = haversineDistance(from, data.geometry[0]) > WALK_TO_ROAD_FIRST_M;
      return say("routed", walkToRoadFirst ? n.wayBackDrawnFar(connectorM) : n.wayBackDrawn(connectorM), "ok");
    } catch {
      return walkTrackerRef.current !== null ? rejoinFailed() : "ended";
    } finally {
      rejoinInFlightRef.current = false;
      setIsFindingWayBack(false);
    }
  };

  /**
   * The third answer to the off-route question, for a walker who gave none.
   *
   * Opt-in via `WalkSettings.continueHeadingOnSilence` (default off) — this is
   * a rebuild taken on an absence of input, not a response to one, so it only
   * runs at all for a walker who has said that's what they want silence to
   * mean. Everyone else's silence still just leaves the old route alone.
   *
   * Runs when the banner lapses, and only rebuilds if the walker is *both*
   * still off route and has held one direction for the whole heading window.
   * Anything else — they rejoined, they stopped, they turned a corner, the GPS
   * stream went quiet — falls back to the old behaviour of leaving the route
   * alone, which is also what every `null` from `sustainedHeading` means.
   *
   * The "still off route" check is not redundant with the banner being up. The
   * banner outlives the excursion that raised it: a walker who wandered off,
   * was asked, ignored the banner and then rejoined would otherwise be rebuilt
   * ninety seconds later around a route they are already walking.
   *
   * Judged against the last fix's timestamp rather than `Date.now()`, for the
   * reason `PaceChecker.evaluationTime` documents — the simulator's stream runs
   * ahead of the wall clock, and a heading window measured against the wrong
   * one can never close.
   */
  const continueInHeadingAfterSilence = () => {
    if (!walkSettingsRef.current.continueHeadingOnSilence) return;
    if (!isOffRouteRef.current) return;
    // Visible options are never overridden; a collapse still being fetched is
    // simply superseded by this rebuild (its `stopWalkTracking` drops the request).
    if (collapseFlow.isOffering()) return;

    const lastFix = latestPaceUpdateRef.current;
    if (!lastFix) return;

    const heading = headingMonitorRef.current?.sustainedHeading(
      lastFix.timestamp,
    );
    if (heading === null || heading === undefined) return;

    const state = midWalkRebuildState();
    if (!state) return;

    const { input, options } = buildHeadingContinuedRebuildRequest(
      state,
      heading,
    );
    void handleBuildWalk(input, { ...options, automatic: true });
  };

  /**
   * Raise the off-route question rather than redrawing, for `deviationMode:
   * ask`. Unlike the slow-pace question, no answer does not simply mean
   * rebuild: the walker may have deliberately stepped off the route, and the
   * cost of ignoring that is nothing. What silence means instead is decided by
   * `continueInHeadingAfterSilence` — the stale route stands unless the walker
   * has spent the whole ninety seconds walking steadily away from it.
   *
   * Nothing extra rate-limits that path. `DeviationMonitor` armed its
   * three-minute cooldown the moment it raised this banner, and one banner can
   * only lapse once, so the worst case is unchanged: one rebuild per cooldown.
   */
  const askBeforeRedrawing = () => {
    if (walkTrackerRef.current === null) return;

    clearDeviationConfirmation();
    deviationConfirmationRef.current = true;
    setDeviationConfirmation(true);
    setDeviationAskedAt(Date.now());

    deviationConfirmTimeoutRef.current = setTimeout(() => {
      deviationConfirmTimeoutRef.current = null;
      deviationConfirmationRef.current = false;
      setDeviationConfirmation(false);
      setDeviationAskedAt(null);
      // No answer: take the walker back to the original shortest route.
      // Not from a stale position: a GPS gap would splice a connector from where they were.
      if (isOffRouteRef.current && Date.now() - lastFixWallRef.current <= STALE_FIX_MS) void runLocalRejoin();
    }, DEVIATION_CONFIRMATION_TIMEOUT_MS);
  };
  askBeforeRedrawingRef.current = askBeforeRedrawing;

  /**
   * Raise the question instead of rebuilding, for a direction the walker set to
   * "ask". A banner, not a dialog — see `PaceConfirmationNotification`.
   *
   * No answer times out differently by direction, and the asymmetry is the
   * point. Ignoring a slow-pace question has a cost the walker can't see coming
   * — they run past the time they said they had — so silence falls back to the
   * old auto behaviour and the route is adjusted. Ignoring an ahead-of-plan
   * question costs nothing: they finish early. Adding a stop to someone's walk
   * because they didn't look at their phone is not a reasonable default.
   */
  const askBeforeRebuilding = (reason: ReplanReason) => {
    if (walkTrackerRef.current === null) return;

    clearPaceConfirmation();
    setPaceConfirmation(reason);

    paceConfirmTimeoutRef.current = setTimeout(() => {
      paceConfirmTimeoutRef.current = null;
      setPaceConfirmation(null);
      if (replanPaceDirection(reason) === "slow" && !collapseFlow.isCollapsed()) {
        runPaceTriggeredRebuild(reason, true);
      }
    }, PACE_CONFIRMATION_TIMEOUT_MS);
  };

  // `planOverride` is passed by the auto-resume path, where `walkPlan` state has just
  // been set and this closure would still read the previous (null) value.
  const handleStartWalk = (planOverride?: WalkPlan) => {
    if (!isSimulating) void requestCompassPermission(); // iOS asks on a tap; elsewhere it is a no-op. A simulated walk never reads the compass.
    // An in-flight rebuild can resolve after unmount; it must not start a GPS watch.
    if (isUnmountedRef.current) return;
    const plan = planOverride ?? walkPlan;
    if (!plan || walkGeometryRef.current.length < 2) {
      setWalkPlanError(uiLang === "he" ? "קודם בונים מסלול." : "Build a walk plan before starting live tracking.");
      return;
    }
    // A start the walker pressed (not the one a rebuild makes for itself) begins from a clean slate:
    // an "update running" flag left behind by a walk that ended mid-update must not block this one.
    if (!planOverride) {
      abandonMidWalkRebuild();
      // A walk the walker started: its clock and totals begin now.
      walkBeganAtRef.current = Date.now();
      // The provider guess covers the last 30 fixes, some from the planning screen or the last walk: start it clean.
      gpsDebug.reset();
      walkLegsBeforeRef.current = { minutes: 0, meters: 0 };
      legElapsedOffsetMinRef.current = 0;
      walkStopsRef.current = new Map();
      noteWalkStops(plan.orderedAttractions);
      // An unanswered question about the last walk would sit over the new one.
      setFeedbackAttractions(null);
      const seedInput = walkInputRef.current ?? { origin: walkGeometryRef.current[0] };
      const seeded = seedPlanState(plan, appLoopRef.current ? { ...seedInput, maxEndDistanceFromOriginMeters: undefined } : seedInput, Date.now(), { budgetMin: statedBudgetRef.current });
      // Kinds the planner chat heard "no" to before the walk stay excluded on it.
      planStateRef.current = applyOps(seeded, statedExcludedRef.current.map((category) => ({ op: "exclude_category" as const, category })), Date.now()).state;
    }
    walkPlanRef.current = plan;
    // Give the map the whole screen for the walk.
    onRequestExpand?.(true);
    const initialPosition =
      (planOverride ? walkInputRef.current?.origin : currentPosition) ??
      walkInputRef.current?.origin ??
      walkGeometryRef.current[0] ??
      null;

    stopWalkTracking();
    latestPaceUpdateRef.current = null;
    lastSegmentIndexRef.current = null;
    setRecordedPointCount(0);
    setCurrentPosition((planOverride ? swapHereRef.current : null) ?? initialPosition);
    swapHereRef.current = null;
    markOffRoute(false);
    setWalkPhase("walking");
    setWalkTrackingMessage(null);

    if (initialPosition) {
      // Anchored at the start of the route: a walk begins at its beginning.
      // Searching the whole line let a round trip (which ends where it began)
      // match the walker to the LAST leg, leaving almost nothing to draw.
      const initialDeviation = detectDeviation(
        initialPosition,
        walkGeometryRef.current,
        0,
      );
      lastSegmentIndexRef.current = initialDeviation.closestSegmentIndex;
      matchedRef.current = {
        segmentIndex: initialDeviation.closestSegmentIndex,
        point: initialDeviation.closestPointOnRoute,
      };
      setRemainingGeometry(
        remainingRoute(
          walkGeometryRef.current,
          initialDeviation.closestSegmentIndex,
          // The matched point, not the raw fix: a fix 60 m off the line would
          // otherwise start the drawn route with a straight cut to a vertex.
          initialDeviation.closestPointOnRoute,
        ),
      );
    } else {
      setRemainingGeometry(walkGeometryRef.current);
    }

    const attractions = plan.orderedAttractions;

    // The announcer and the nearby store belong to the whole walk, not to one
    // route: a re-plan restarts this function but must not re-announce places.
    const discovery = discoveryRef.current ?? new DiscoveryLoader();
    discoveryRef.current = discovery;
    discovery.setLang(uiLang);
    const memory = companionMemoryRef.current;
    if (memory) discovery.setMemory(memory.interactions, memory.sessionCount);
    const announcer =
      announcerRef.current ??
      new PoiAnnouncer(walkInputRef.current?.preferredCategories ?? []);
    announcerRef.current = announcer;
    // The plan's stops are collection members; frames and scores follow the new
    // route, and only geometry the earlier scans do not cover is scanned.
    discovery.setRoute(
      walkGeometryRef.current,
      1000 / (walkInputRef.current?.walkingPaceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM),
      walkInputRef.current?.preferredCategories ?? [],
    );
    discovery.addPlanStops(attractions);
    void discovery.ensureCovered(
      walkGeometryRef.current,
      (latestPaceUpdateRef.current as PaceUpdate | null)?.timestamp ?? Date.now(),
    );

    // Reused across re-plans within the same walk — only a fresh build resets it.
    const visits = visitTrackerRef.current ?? new VisitTracker();
    visitTrackerRef.current = visits;

    const planInput = walkInputRef.current;
    speedEstimatorRef.current = new SpeedEstimator();
    liveSpeedRef.current = new LiveSpeed();
    paceAdvisorRef.current = planInput
      ? new PaceAdvisor(planInput.walkingPaceMinPerKm)
      : null;
    if (planInput && paceCarryRef.current.cardTimes) paceAdvisorRef.current?.restoreCardTimes(paceCarryRef.current.cardTimes);
    // The same walk, the same plan pace: the question that was answered "Keep" (or is waiting out its quiet period) stays so.
    const carriedMismatch = paceCarryRef.current.mismatch;
    paceMismatchRef.current = planInput
      ? carriedMismatch && carriedMismatch.plannedPace === planInput.walkingPaceMinPerKm
        ? carriedMismatch
        : new PaceMismatchWatcher(planInput.walkingPaceMinPerKm)
      : null;
    firstFixAtRef.current = null;
    accuracyHistoryRef.current = [];
    goodFixStreakRef.current.reset();

    // The dot is published first, so nothing the engine does can freeze it; a throw in the engine is logged, not fatal.
    const onPositionUpdate = (update: PaceUpdate) => {
      // The dot accepts any fix the tracker lets through (<=150 m); speed, deviation and visits only trust fixes this
      // good. A poor fix still moves the dot, but never changes what the engine believes.
      const now = Date.now();
      accuracyHistoryRef.current = [
        ...accuracyHistoryRef.current.filter((x) => update.timestamp - x.t <= LOW_ACCURACY_WINDOW_MS),
        { t: update.timestamp, acc: update.accuracyMeters },
      ];
      goodFixStreakRef.current.record(update.accuracyMeters);
      const held = trailFilterRef.current.dotHeld(update.currentPosition, update.accuracyMeters, update.timestamp);
      const due = !held && now - lastGpsUpdateRef.current >= POSITION_PUBLISH_MS;
      // While the phone stands nothing is published: the dot, its halo, the gold tail and the map stay still.
      let shownDot: Coordinates | null = null;
      if (!held) {
        // A simulated walk has no GPS jitter and no Doppler: its dot always follows.
        const decision = isSimulating
          ? { publish: true, coordinates: update.currentPosition }
          : dotStabilizerRef.current.push({
          coordinates: update.currentPosition,
          accuracyM: update.accuracyMeters,
          speedMps: update.speedMps,
          timestamp: update.timestamp,
        });
        dotStillRef.current = !decision.publish;
        if (!isSimulating) {
          const stab = dotStabilizerRef.current;
          gpsDebug.dot({
            state: stab.state,
            holding: stab.holding,
            held: stab.stats.held,
            escapes: stab.stats.escapes,
            recentres: stab.stats.recentres,
            raw: update.currentPosition,
            shown: decision.coordinates,
            timestamp: update.timestamp,
            trend: stab.trending,
            dopplerTrusted: stab.dopplerTrusted(update.timestamp),
            contradictions: stab.stats.contradictions,
            fastRadiusM: stab.fastRadius,
            fastStarts: stab.stats.fastStarts,
          });
        }
        if (decision.publish) dotPendingRef.current = decision.coordinates;
        if (due && dotPendingRef.current) {
          shownDot = dotPendingRef.current;
          dotPendingRef.current = null;
        }
      }
      if (due) lastGpsUpdateRef.current = now;
      if (shownDot) {
        gpsDebug.published();
        setCurrentPosition(shownDot);
        setCurrentAccuracyM(update.accuracyMeters);
      }
      // Doppler the stabilizer caught contradicting the positions (stuck at 0 while walking) never reaches the
      // engine: live speed, the sustained estimate and the trail then fall back to positions.
      const engineUpdate =
        !isSimulating && !dotStabilizerRef.current.dopplerTrusted(update.timestamp) ? { ...update, speedMps: undefined } : update;
      if (update.accuracyMeters > ENGINE_MAX_ACCURACY_M) {
        // Stats lane: a poor fix keeps the clock running, and the walked distance follows the shown dot. Trail,
        // off-route, visits, discovery and pace stay engine-grade only.
        latestPaceUpdateRef.current = engineUpdate;
        lastFixWallRef.current = Date.now();
        startLegClock(update.timestamp);
        if (shownDot) {
          const onRoute = detectDeviation(shownDot, walkGeometryRef.current, lastSegmentIndexRef.current);
          lastSegmentIndexRef.current = onRoute.closestSegmentIndex;
          matchedRef.current = { segmentIndex: onRoute.closestSegmentIndex, point: onRoute.closestPointOnRoute };
          refreshWalkStats();
        }
        return;
      }
      try {
        runEngine(engineUpdate, due);
      } catch (e) {
        gpsDebug.error(e);
        console.error("walk engine error", e);
      }
    };

    // The first fix of the leg (engine-grade or not) starts its clock.
    const startLegClock = (timestamp: number) => {
      if (firstFixAtRef.current !== null) return;
      firstFixAtRef.current = resumedStartRef.current ?? timestamp;
      // A cooldown armed on the previous leg's clock (the simulator's runs 10x ahead) must not outlast its length here.
      replanTriggerRef.current?.capCooldown(timestamp);
      paceMismatchRef.current?.startLeg(timestamp);
    };

    // Throttle setState calls to at most once per second (LOW-2): `due` says the dot was published on this fix.
    const runEngine = (update: PaceUpdate, due: boolean) => {
      latestPaceUpdateRef.current = update;
      lastFixWallRef.current = Date.now();
      headingSmootherRef.current.push({
        position: update.currentPosition,
        accuracyM: update.accuracyMeters,
        timestamp: update.timestamp,
        headingDeg: update.headingDeg,
        speedMps: update.speedMps,
      });
      // Every accepted fix, outside the 1 s throttle below: the beam's lag is the sum of the delays, so none is added here.
      // A simulated walk steers the beam by its raw path bearing; the smoother would add seconds of lag.
      walkerHeading.setGps(isSimulating && update.headingDeg != null ? update.headingDeg : headingSmootherRef.current.current(update.timestamp));
      startLegClock(update.timestamp);

      liveSpeedRef.current?.record({ timestamp: update.timestamp, speedMps: update.speedMps });
      speedEstimatorRef.current?.record({
        coordinates: update.currentPosition,
        timestamp: update.timestamp,
        accuracyMeters: update.accuracyMeters,
        speedMps: update.speedMps,
      });
      paceAdvisorRef.current?.record(
        {
          coordinates: update.currentPosition,
          timestamp: update.timestamp,
        },
        isNearAnyStop(update.currentPosition, attractions, ADVISOR_STOP_QUIET_RADIUS_M),
      );

      // Feed the re-plan windows from every accepted fix, not from the coarse
      // pace-check tick — the stop/slow detection needs the full sample stream.
      // A fix at a planned stop is the walk working, not slowness (`atStop`).
      paceCheckerRef.current?.recordSample(
        {
          coordinates: update.currentPosition,
          timestamp: update.timestamp,
        },
        isNearAnyStop(update.currentPosition, attractions, VISIT_RADIUS_METERS),
      );

      // Visited detection runs on every accepted fix, like the alerter — a stop
      // walked past between two throttled ticks must still count as reached.
      const newlyVisited = goodFixStreakRef.current.settled
        ? visits.recordPosition(update.currentPosition, attractions, update.accuracyMeters)
        : [];
      if (newlyVisited.length > 0) {
        for (const id of newlyVisited) discovery.setState(id, "visited");
        setVisitedAttractionIds([...visits.visitedIds]);
      }
      if (walkSettings.learningConsent === "granted") {
        foodDwellRef.current.update(update.currentPosition, update.timestamp, [
          ...attractions,
          ...discovery.items().map((i) => i.attraction),
        ]);
      }

      if (!due) return;
      setAttractionDistances(update.attractionDistances);
      setStopMetersAhead(update.stopMetersAhead ?? {});
      setWalkTrackingMessage(null);
      const trailPoint = trailFilterRef.current.accept(update.currentPosition, update.timestamp, update.accuracyMeters, update.speedMps, update.kind);
      if (trailPoint) {
        walkedTrackRef.current.push(trailPoint);
        setWalkedVersion((v) => v + 1);
        if (walkedTrackRef.current.length > 5_000) {
          // Keep the whole walk's shape at half the resolution rather than only its tail.
          walkedTrackRef.current = walkedTrackRef.current.filter((_, i) => i % 2 === 0);
        }
      }

      // Recorded on and off the route alike. Where the walker is going is a
      // fact about the walker, not about the plan, and the question it answers
      // is asked ninety seconds after the deviation that raised it — by which
      // point a window that had only started filling at the threshold would
      // have thrown away the run-up that shows they were already going there.
      headingMonitorRef.current?.record(
        update.currentPosition,
        update.timestamp,
      );

      const deviation = detectDeviation(
        update.currentPosition,
        walkGeometryRef.current,
        lastSegmentIndexRef.current,
      );
      lastSegmentIndexRef.current = deviation.closestSegmentIndex;
      matchedRef.current = {
        segmentIndex: deviation.closestSegmentIndex,
        point: deviation.closestPointOnRoute,
      };

      // The badge is pure information and appears the moment the walker is off
      // route. The monitor below decides the separate question of whether to
      // offer a rebuild, and takes its time over it — the sustain window gates
      // the offer, never the badge.
      // Hysteresis (off >50 m, on <30 m) and an accuracy gate, so a walker
      // hovering around the line does not flicker the state.
      const offRoute = offRouteGateRef.current.next(
        isOffRouteRef.current,
        deviation.deviationMeters,
        update.accuracyMeters,
        walkSettingsRef.current.deviationDistanceM,
        {
          trusted: (update.kind ?? "watch") === "watch" && trailFilterRef.current.judgedGood(update.timestamp),
          stopped: trailFilterRef.current.isStopped(update.timestamp),
        },
      );
      markOffRoute(offRoute);

      deviationMonitorRef.current?.record(offRoute, update.timestamp);
      lastDeviationRef.current = { atMs: update.timestamp, deviationM: deviation.deviationMeters };
      dismissalRef.current.feed({
        atMs: update.timestamp,
        offRoute,
        deviationM: deviation.deviationMeters,
        accuracyM: update.accuracyMeters,
      });
      if (offRouteDismissedRef.current && !dismissalRef.current.active(update.timestamp)) {
        offRouteDismissedRef.current = false;
        setOffRouteDismissed(false);
      }
      // Fix timestamps only. A walker 400 m+ away for 60 s, two failed rejoins or
      // 8 minutes off route collapse into direction options.
      collapseFlow.feed({
        atMs: update.timestamp,
        deviationM: deviation.deviationMeters,
        accuracyM: update.accuracyMeters,
        timeTriggerSuppressed: dismissalRef.current.active(update.timestamp),
      });

      // What to tell a walker who is off the line: a turn if their recent
      // movement gives a heading, a compass direction if it does not.
      setOffRouteHint(
        offRoute
          ? (() => {
              const turn = turnInstruction(
                headingMonitorRef.current?.recentHeading(update.timestamp) ?? null,
                update.currentPosition,
                deviation.closestPointOnRoute,
              );
              return { kind: turn.kind, distanceM: turn.distanceM, bearing: turn.bearing };
            })()
          : null,
      );
      if (offRoute) {
        const rounded = Math.max(10, Math.round(deviation.deviationMeters / 10) * 10);
        setOffRouteMeters((prev) => (Math.abs(rounded - prev) >= 10 ? rounded : prev));
      }
      if (!offRoute) setRouteOrderAsk(false);
      refreshWalkStats();

      // Places ahead / left / right. Local only: the collection was scanned once
      // up front, and a walker far outside it triggers (at most) one more scan.
      // On the route, side and distance come from the cross-track frame and the
      // level's gates (`eligibleForCallout`); a GPS heading never decides left or
      // right there. Off the route the walker's own recent heading does.
      // A cyclist is "outside the scan" only after ~5 min of travel, not 450 m.
      const scanKmh = speedEstimatorRef.current?.current(update.timestamp)?.kmh;
      void discovery.maybeScanAround(
        update.currentPosition,
        update.timestamp,
        scanKmh != null ? scanKmh / 3.6 : undefined,
      );
      const level = walkSettingsRef.current.calloutLevel;
      const heading = headingMonitorRef.current?.recentHeading(update.timestamp) ?? null;
      const unvisitedStops = attractions.filter((a) => !visits.visitedIds.has(a.id));
      const stopIds = new Set(unvisitedStops.map((a) => a.id));
      const alreadyUp = new Set(announcer.active().map((a) => a.place.id));
      let shown: Announcement[];
      if (
        calloutsSuppressed({
          collapsed: collapseFlow.isCollapsed(),
          offRoute,
          cardVisible: cardVisibleRef.current,
          offRouteDismissed: offRouteDismissedRef.current,
          askUp: deviationConfirmationRef.current || companionQuestionUpRef.current,
        })
      ) {
        // Direction options are pending or on screen, or the off-route card is
        // up: nothing new is announced until it is dismissed.
        shown = announcer.expire(update.timestamp);
      } else if (!offRoute) {
        const alongM = discovery.alongM(
          deviation.closestSegmentIndex,
          deviation.closestPointOnRoute,
        );
        discovery.noteWalker(alongM);
        const planSpeedMps =
          1000 / (60 * (walkInputRef.current?.walkingPaceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM));
        const measuredKmh = speedEstimatorRef.current?.current(update.timestamp);
        const eligible = discovery.eligible({
          alongM,
          speedMps: (measuredKmh?.kmh ?? planSpeedMps * 3.6) / 3.6,
          level,
          nowFixMs: update.timestamp,
          ctx: {
            nearTurn: discovery.isNearTurn(alongM),
            nearStop: isNearAnyStop(update.currentPosition, unvisitedStops, STOP_QUIET_M),
            cardVisible: cardVisibleRef.current,
            paused: measuredKmh?.state === "paused",
            offRoute: false,
            onScreen: announcer.active().length,
            planStopIds: stopIds,
            preferred: walkInputRef.current?.preferredCategories ?? [],
            planSpeedMps,
          },
        });
        shown = announcer.check(
          update.currentPosition,
          heading,
          routeDirectionDeg(
            walkGeometryRef.current,
            deviation.closestSegmentIndex,
            deviation.closestPointOnRoute,
          ),
          eligible.map(itemToPlace),
          stopIds,
          update.timestamp,
          {
            trusted: true,
            frameOf: (id) => discovery.relationOf(id, alongM, update.currentPosition),
          },
        );
      } else {
        const stopPlaces: NearbyPlace[] = unvisitedStops.map((a) => ({
          ...a,
          source: "osm" as const,
          verification: "registered" as const,
          kind: "poi" as const,
        }));
        shown = announcer.check(
          update.currentPosition,
          heading,
          null,
          [...stopPlaces, ...discovery.offRoutePlaces(level)],
          stopIds,
          update.timestamp,
        );
      }
      // The collection is the one "announced once" record; it also feeds the
      // level's budgets (gap, per-10-minutes, category cooldown).
      for (const a of shown) {
        if (!alreadyUp.has(a.place.id)) discovery.recordAnnounced(a.place.id, update.timestamp);
      }
      setCallouts(shown);

      // The off-route card may carry ONE line about something right here.
      const here = offRoute ? discovery.whileHere(update.currentPosition) : null;
      if (here) {
        const { relation } = relatePlace(
          update.currentPosition,
          heading,
          null,
          here.item.attraction.coordinates,
        );
        const side = relation === "left" || relation === "right" ? relation : "on";
        setWhileHereNote(
          walkCopy.discovery.text("en", "deviation.whileHere", {
            name: here.item.attraction.name,
            m: Math.max(10, Math.round(here.distanceM / 10) * 10),
            side: walkCopy.discovery.text("en", `side.${side}`),
          }),
        );
      } else {
        setWhileHereNote(null);
      }

      const remaining = remainingRoute(
        walkGeometryRef.current,
        deviation.closestSegmentIndex,
        deviation.closestPointOnRoute,
      );
      // Off route the match jumps around (a loop can match its tail): keep the line as it was.
      // While the dot holds (standing), the line starts where the dot is: no slide with the jitter.
      if (!offRoute && !dotStillRef.current) setRemainingGeometry(remaining);
      void shortcut.feed();
    };

    const onGpsError = (error: { isTimeout: boolean; message: string }) => {
      if (error.isTimeout) {
        setWalkTrackingMessage(
          uiLang === "he"
            ? "אות ה-GPS חלש. ממתינים למיקום הבא…"
            : "GPS signal is weak right now. Waiting for the next location update...",
        );
        return;
      }
      setWalkTrackingMessage(uiLang === "he" ? `בעיה במעקב: ${error.message}` : `Live tracking issue: ${error.message}`);
    };

    const tracker = isSimulating
      ? new SimulatedWalkTracker(
          walkGeometryRef.current,
          onPositionUpdate,
          attractions,
          walkInputRef.current?.walkingPaceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM,
        )
      : new WalkTracker(onPositionUpdate, onGpsError, attractions, walkGeometryRef.current, setGpsState);
    walkTrackerRef.current = tracker;
    tracker.start();

    const recorder = new WalkRecorder(30_000);
    walkRecorderRef.current = recorder;
    setIsRecording(true);
    recorder.start(() => {
      const update = latestPaceUpdateRef.current;
      if (update) {
        setRecordedPointCount((count) => count + 1);
      }
      return update;
    });

    const input = walkInputRef.current;
    if (!input) {
      return;
    }

    // Carried across re-plans within the same walk, so the cooldown armed by the
    // last re-plan still applies to the next one.
    const trigger =
      replanTriggerRef.current ?? new ReplanTrigger(input.walkingPaceMinPerKm);
    trigger.setPlannedPace(input.walkingPaceMinPerKm);
    replanTriggerRef.current = trigger;

    const checker = new PaceChecker(walkSettingsRef.current, trigger, (reason, response) => {
      if (response === "auto") {
        if (collapseFlow.isCollapsed()) return;
        runPaceTriggeredRebuild(reason, true);
        return;
      }

      askBeforeRebuilding(reason);
    });
    paceCheckerRef.current = checker;
    checker.start();

    // A fresh window per walk, and per re-plan: a heading measured against
    // geometry that has been replaced says nothing about the route the walker
    // is on now.
    headingMonitorRef.current = new HeadingMonitor();

    deviationMonitorRef.current = new DeviationMonitor(walkSettingsRef.current, () => {
      // "All OK, continue" was answered: do not ask again until the dismissal lifts.
      if (dismissalRef.current.active()) return;
      // Ask first, in every mode: redraw from here (a fresh route to the stops still ahead), or let the walker walk.
      askBeforeRedrawing();
    });
  };

  // Undo the last automatic re-plan: put the walker back on the route they had,
  // starting from wherever they are now.
  const revertToSnapshot = (snapshot: PlanSnapshot) => {
    const resumePosition =
      latestPaceUpdateRef.current?.currentPosition ??
      currentPosition ??
      snapshot.input.origin;

    abandonMidWalkRebuild();
    // Back on the first plan of the chain: its budget is the one it started with, so the minutes spent since then
    // count against it (the offset), and the walk's totals go back to what they were before that plan began.
    const spentLeg = walkStatsRef.current;
    const bankedNow = walkLegsBeforeRef.current;
    const bankedThen = snapshot.banked ?? bankedNow;
    const restoredAt = detectDeviation(resumePosition, snapshot.geometry, 0);
    const restoredProgressM = progressAlong(snapshot.geometry, restoredAt.closestSegmentIndex, restoredAt.closestPointOnRoute).walkedM;
    walkLegsBeforeRef.current = {
      minutes: bankedThen.minutes,
      meters: Math.max(0, bankedNow.meters + (spentLeg?.walkedM ?? 0) - restoredProgressM),
    };
    legElapsedOffsetMinRef.current = Math.max(0, bankedNow.minutes + (spentLeg?.elapsedMin ?? 0) - bankedThen.minutes);
    resumedStartRef.current = null;
    stopWalkTracking();
    walkInputRef.current = { ...snapshot.input, origin: resumePosition };
    setLastWalkInput(walkInputRef.current);
    walkStartTimeRef.current = snapshot.startTime;
    routeRulesRef.current = snapshot.routeRules;
    setActiveAccess((snapshot.routeRules as { access?: unknown } | undefined)?.access);
    latestPaceUpdateRef.current = null;
    setPinnedTimeWarning(null);
    setPreviousPlan(null);
    // The snapshot is the *first* of a re-plan chain, so reverting undoes every
    // rebuild since — and with them every stop those rebuilds took. Offering to
    // put back stops the walker is standing on again would be nonsense.
    setLostStops([]);

    // Undo the re-plan, not the walk: stops already reached stay reached, so the
    // restored plan lists only what is still ahead. The geometry is the original
    // route line — it can't be recomputed offline, and following it past a stop
    // that's already done is harmless.
    const visitedIds = visitTrackerRef.current?.visitedIds ?? new Set<string>();
    const keptIndices = snapshot.plan.orderedAttractions
      .map((a, i) => (visitedIds.has(a.id) ? -1 : i))
      .filter((i) => i >= 0);
    let restoredPlan = snapshot.plan;
    if (keptIndices.length !== snapshot.plan.orderedAttractions.length) {
      const orderedAttractions = keptIndices.map(
        (i) => snapshot.plan.orderedAttractions[i],
      );
      // The results list pairs stop N with segment N. Trimming one list and
      // not the other re-labels every surviving stop with someone else's leg.
      const segments = keptIndices
        .map((i) => snapshot.plan.segments[i])
        .filter((s) => s !== undefined);
      // The snapshot's totals cover the whole original route, including the legs
      // just trimmed — recompute them from what's actually left so the header
      // matches the legs listed underneath it.
      restoredPlan = {
        ...snapshot.plan,
        orderedAttractions,
        segments,
        totalDistanceMeters: segments.reduce((sum, s) => sum + s.distanceMeters, 0),
        totalMinutes:
          segments.reduce((sum, s) => sum + s.walkingMinutes, 0) +
          orderedAttractions.reduce((sum, a) => sum + a.avgVisitMinutes, 0),
      };
    }

    showPlan(restoredPlan, snapshot.geometry, true);
    setCurrentPosition(resumePosition);

    if (snapshot.geometry.length >= 2) {
      handleStartWalk(restoredPlan);
    }
  };

  const handleRevertPlan = () => {
    if (previousPlan) revertToSnapshot(previousPlan);
  };

  /**
   * "Wait, I wanted that one back."
   *
   * Pins the stop for real — the same pin the list and the map toggles write,
   * so it is protected from every later rebuild too and not just from this one
   * — and then rebuilds with it in the kept set. The pin is written through the
   * ref as well as through state because the request is built in this same
   * tick, before React has committed anything.
   *
   * The stop stays on the dropped list until the rebuild actually returns it;
   * `stopsLostInRebuild` takes it off when it appears in the new plan. If the
   * rebuild fails, the walker still has the offer in front of them.
   */
  const recallDroppedStop = (attractionId: string) => {
    droppedStopIdsRef.current.delete(attractionId); // asked for back: discovery may offer it again
    const lost = lostStops.find((s) => s.attraction.id === attractionId);
    if (!lost) return;
    const state = midWalkRebuildState();
    if (!state) return;

    const nextPinned = pinnedAttractionIdsRef.current.includes(attractionId)
      ? pinnedAttractionIdsRef.current
      : [...pinnedAttractionIdsRef.current, attractionId];
    pinnedAttractionIdsRef.current = nextPinned;
    setPinnedAttractionIds(nextPinned);

    const { input, options } = buildRecallRebuildRequest(
      { ...state, pinnedIds: nextPinned },
      lost.attraction,
    );
    void handleBuildWalk(input, options);
  };

  // "Add to walk" on a map popup. A planned walk with a route line keeps its line: only the stretch around the place is
  // re-routed (free router, no model) and the place joins the stops where it falls. No line to keep, a far place or a
  // router failure rebuild the walk with the place, as before. With no walk yet it waits in the wishlist.
  const addMapPlaceToWalk = (place: Attraction) => {
    const plan = walkPlanRef.current;
    const input = walkInputRef.current;
    if (plan && input && walkPhase === "planned") {
      if (plan.orderedAttractions.some((a) => a.id === place.id)) return;
      setWishlist((current) => [...current, place]);
      // One at a time: a second add starts from the walk the first one made.
      spliceChainRef.current = spliceChainRef.current.then(() => addPlaceKeepingRoute(place)).catch(() => undefined);
      return;
    }
    setWishlist((current) => (current.some((a) => a.id === place.id) ? current : [...current, place]));
  };

  const addPlaceKeepingRoute = async (place: Attraction) => {
    const plan = walkPlanRef.current;
    const input = walkInputRef.current;
    const before = captureChatEditSnapshot();
    if (!plan || !input || !before || walkPhaseRef.current !== "planned" || cancelBuildRef.current !== null) return;
    if (plan.orderedAttractions.some((a) => a.id === place.id)) return;
    const pinsBefore = pinnedAttractionIdsRef.current;
    const savedBefore = savedWalkIdRef.current;
    const spliced = await spliceStopIntoWalk(plan, place, input.walkingPaceMinPerKm, orsViaRouter());
    // The walk on screen changed while that was being routed: leave it alone.
    if (walkPlanRef.current !== plan || walkPhaseRef.current !== "planned") return;
    if (!spliced) {
      await handleBuildWalk(input, { keepAttractions: [...plan.orderedAttractions, place], fillRemainingTime: false });
      return;
    }
    const next = { ...input, availableMinutes: Math.max(input.availableMinutes, Math.ceil(spliced.plan.totalMinutes)) };
    walkInputRef.current = next;
    setLastWalkInput(next);
    setWalkBookmarked(false);
    showPlan(spliced.plan, spliced.geometry, true);
    // Saved as a planned walk, as a rebuild is.
    if (isSignedIn) {
      savedWalkIdRef.current = saveBuiltWalk(
        newWalkFromPlan(next, spliced.plan.orderedAttractions, spliced.plan.totalMinutes, spliced.plan.totalDistanceMeters, routeRulesRef.current as Record<string, unknown> | undefined, spliced.geometry),
      ).then((id) => {
        setWalksVersion((v) => v + 1);
        return id;
      });
    }
    noteVersion();
    const t = walkCopy.notice[uiLang === "he" ? "he" : "en"];
    noticeSeqRef.current += 1;
    setPlanNotice({
      id: noticeSeqRef.current,
      text: t.added(place.name, Math.round(spliced.plan.totalMinutes - plan.totalMinutes)),
      tone: "ok",
      onUndo: () => {
        restorePlannedWalk(before, pinsBefore, savedBefore);
        setPlanNotice(null);
      },
    });
  };

  // The planned walk exactly as a snapshot had it (Undo of a removal, or a removal that could not be built).
  const restorePlannedWalk = (snap: PlanSnapshot, pins: string[], saved: Promise<string | null> | null) => {
    walkInputRef.current = snap.input;
    setLastWalkInput(snap.input);
    routeRulesRef.current = snap.routeRules;
    setActiveAccess((snap.routeRules as { access?: unknown } | undefined)?.access);
    savedWalkIdRef.current = saved;
    setWalkPlanError(null);
    showPlan(snap.plan, snap.geometry, true);
    pinnedAttractionIdsRef.current = pins;
    setPinnedAttractionIds(pins);
    noteVersion();
  };

  // Back to a walk built earlier in this Plan visit: exactly as it was (line, stops, order). No model, no build, and
  // its saved-walk record is reused, not re-created.
  const switchToVersion = (id: number) => {
    const v = versions.items.find((x) => x.id === id);
    if (!v || id === versions.currentId || walkPhaseRef.current !== "planned" || cancelBuildRef.current !== null) return;
    setVersions((cur) => selectVersion(cur, id));
    setWalkBookmarked(false);
    restorePlannedWalk(v.data.snap, v.data.pins, v.data.saved);
    setPlanNotice(null);
  };

  // "Remove from walk" on a stop's map popup, before the walk starts: the same walk without that stop (other stops,
  // their order, start, end and route rules as they were). The last stop becomes a short walk with no stops.
  const removeStopFromPlannedWalk = async (stopId: string) => {
    const plan = walkPlanRef.current;
    const input = walkInputRef.current;
    const before = captureChatEditSnapshot();
    const removed = plan?.orderedAttractions.find((a) => a.id === stopId);
    if (!plan || !input || !before || !removed || removed.tags?.destination === "1" || walkPhaseRef.current !== "planned" || cancelBuildRef.current !== null) return;
    const t = walkCopy.notice[uiLang === "he" ? "he" : "en"];
    const pinsBefore = pinnedAttractionIdsRef.current;
    const savedBefore = savedWalkIdRef.current;
    const undo = () => {
      restorePlannedWalk(before, pinsBefore, savedBefore);
      setPlanNotice(null);
    };
    const say = (text: string, tone: "ok" | "warn", withUndo: boolean) => {
      noticeSeqRef.current += 1;
      setPlanNotice({ id: noticeSeqRef.current, text, tone, onUndo: withUndo ? undo : undefined });
    };
    const { kept, last } = stopsAfterRemoval(plan.orderedAttractions, stopId);
    const pinsAfter = pinsBefore.filter((id) => id !== stopId);
    if (last) {
      const pick = await routeNoStopWalk({ origin: input.origin, endAnchor: input.endAnchor, walkingPaceMinPerKm: input.walkingPaceMinPerKm }, plan.totalMinutes);
      // The walk on screen changed while that was being routed: leave it alone.
      if (walkPlanRef.current !== plan || walkPhaseRef.current !== "planned") return;
      if (!pick) {
        say(t.removeFailed, "warn", false);
        return;
      }
      const shortWalk: WalkPlan = { orderedAttractions: [], segments: [], totalDistanceMeters: pick.distanceM, totalMinutes: pick.minutes, feasible: true, droppedAttractions: [], geometry: pick.geometry };
      const next = { ...input, availableMinutes: Math.max(1, Math.round(pick.minutes)) };
      walkInputRef.current = next;
      setLastWalkInput(next);
      showPlan(shortWalk, pick.geometry, true);
      pinnedAttractionIdsRef.current = [];
      setPinnedAttractionIds([]);
      noteVersion();
      say(t.removedNoStops(removed.name), "ok", true);
      return;
    }
    const requestBefore = buildWalkRequestIdRef.current;
    const built = await handleBuildWalk(input, { keepAttractions: kept, fixedOrder: true, aiDecided: true, fillRemainingTime: false });
    if (built) {
      keepPinned(pinsAfter, built);
      say(t.removed(removed.name), "ok", true);
    } else if (buildWalkRequestIdRef.current === requestBefore + 1) {
      // Our build failed and nothing newer replaced it: the walk on screen goes back to what it was.
      restorePlannedWalk(before, pinsBefore, savedBefore);
      say(t.removeFailed, "warn", false);
    }
  };

  // "Remove from walk" while walking: the chat's removal (notice with Undo); the last stop ahead takes the way back instead.
  const removeStopMidWalk = async (stopId: string) => {
    const state = midWalkRebuildState();
    const stops = state?.currentAttractions ?? [];
    const removed = stops.find((a) => a.id === stopId);
    if (!state || !removed) return;
    const t = walkCopy.notice[uiLang === "he" ? "he" : "en"];
    if (midWalkRebuildInFlightRef.current) {
      showWalkNotice(t.stillUpdating, "warn");
      return;
    }
    if (!stopsAfterRemoval(stops, stopId).last) {
      runDropStopsRebuild([stopId], undefined, true);
      return;
    }
    const newlyDropped = !droppedStopIdsRef.current.has(stopId);
    droppedStopIdsRef.current.add(stopId);
    if (await runHeadBack()) showWalkNotice(t.removedNoStops(removed.name), "ok", true, undefined, newlyDropped ? [stopId] : undefined);
    else if (newlyDropped) droppedStopIdsRef.current.delete(stopId);
  };

  // The stop popup's button. The tap that opened the popup just pinned the stop: take that pin off first.
  const removeStopFromMap = (stopId: string) => {
    setPickedStopId((cur) => dropPickIfRemoved(cur, stopId));
    if (walkPhaseRef.current === "walking") {
      const pins = pinnedAttractionIdsRef.current.filter((id) => id !== stopId);
      pinnedAttractionIdsRef.current = pins;
      setPinnedAttractionIds(pins);
      void removeStopMidWalk(stopId);
    } else {
      void removeStopFromPlannedWalk(stopId);
    }
  };

  // "From saved places": all picked places join the wishlist; a planned walk is rebuilt once with them.
  const addSavedPlacesToWalk = (places: Attraction[]) => {
    const plan = walkPlanRef.current;
    const input = walkInputRef.current;
    const fresh = places.filter((p) => !wishlist.some((w) => w.id === p.id));
    setWishlist((current) => [...current, ...fresh.filter((p) => !current.some((c) => c.id === p.id))]);
    if (plan && input && walkPhase === "planned") {
      const extra = fresh.filter((p) => !plan.orderedAttractions.some((a) => a.id === p.id));
      if (extra.length > 0) void handleBuildWalk(input, { keepAttractions: [...plan.orderedAttractions, ...extra], fillRemainingTime: false });
    }
  };

  // "Add to walk" on a place the walker was told about: the same rebuild as
  // recalling a dropped stop — pinned, so no later rebuild takes it back out.
  const addNearbyPlaceToWalk = (place: NearbyPlace) => {
    if (place.verification === "detected") return;
    const state = midWalkRebuildState();
    if (!state) return;
    discoveryRef.current?.setState(place.id, "added");
    const nextPinned = pinnedAttractionIdsRef.current.includes(place.id)
      ? pinnedAttractionIdsRef.current
      : [...pinnedAttractionIdsRef.current, place.id];
    pinnedAttractionIdsRef.current = nextPinned;
    setPinnedAttractionIds(nextPinned);
    // Only the plan's own fields go to the planner API.
    const attraction: Attraction = {
      id: place.id,
      name: place.name,
      coordinates: place.coordinates,
      category: place.category,
      avgVisitMinutes: place.avgVisitMinutes,
      tags: place.tags,
    };
    const { input, options } = buildRecallRebuildRequest(
      { ...state, pinnedIds: nextPinned },
      attraction,
    );
    void handleBuildWalk(input, options);
  };

  const dismissCallout = (placeId: string) => {
    announcerRef.current?.dismiss(placeId);
    discoveryRef.current?.setState(placeId, "dismissed");
    setSelectedCallout(null);
    setCallouts(announcerRef.current?.active() ?? []);
  };

  // A stop-less option (a round trip, or the way home) has no stops to re-plan
  // around: its previewed line IS the route, so it is walked as drawn instead of
  // being rebuilt by `/api/walk-plan` into something the walker never saw.
  const startFromOptionRoute = (option: OfferedOption) => {
    const state = midWalkRebuildState();
    if (!state) return;
    // An update that is still running was asked for before this route: it must not overwrite it.
    abandonMidWalkRebuild();
    const { input } = buildOptionRebuildRequest(state, []);
    if (walkPlanRef.current && walkInputRef.current) {
      const snapshot: PlanSnapshot = {
        plan: walkPlanRef.current,
        input: walkInputRef.current,
        geometry: walkGeometryRef.current,
        startTime: walkStartTimeRef.current,
        routeRules: routeRulesRef.current,
        banked: { ...walkLegsBeforeRef.current },
      };
      setPreviousPlan((prev) => prev ?? snapshot);
    }
    bankCurrentLeg();
    const plan: WalkPlan = {
      orderedAttractions: [],
      segments: [],
      totalDistanceMeters: option.distanceM,
      totalMinutes: option.minutes,
      feasible: true,
      droppedAttractions: [],
      geometry: option.geometry,
    };
    stopWalkTracking();
    walkInputRef.current = input;
    setLastWalkInput(input);
    walkStartTimeRef.current = Date.now();
    latestPaceUpdateRef.current = null;
    showPlan(plan, option.geometry, true);
    setCurrentPosition(input.origin);
    handleStartWalk(plan);
  };

  // The walker picked a direction: rebuild through exactly its stops, from here.
  const chooseOption = (index: number) => {
    const offer = collapseFlow.offer;
    const option = offer?.options[index];
    if (!option) return;
    const state = midWalkRebuildState();
    if (!state) return;
    // A route with stops is a rebuild, and only one runs at a time: keep the sheet open and say so.
    if (option.stops.length > 0 && midWalkRebuildInFlightRef.current) {
      showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].stillUpdating, "warn");
      return;
    }
    collapseFlow.resolve();
    if (option.stops.length === 0) {
      startFromOptionRoute(option);
      return;
    }
    const { input, options } = buildOptionRebuildRequest(
      state,
      option.stops.map((s) => s.attraction),
    );
    void handleBuildWalk(input, options);
  };

  // "Back to my plan": after a collapse that is the existing redraw-from-here;
  // from "Show me something different" it simply closes the sheet.
  const backFromOptions = () => {
    const mode = collapseFlow.offer?.mode;
    collapseFlow.resolve();
    if (mode === "collapse") runDeviationTriggeredRebuild();
  };

  const toggleAttractionPin = (attractionId: string) => {
    setPinnedAttractionIds((prev) => {
      const next = prev.includes(attractionId)
        ? prev.filter((id) => id !== attractionId)
        : [...prev, attractionId];
      // The PaceChecker callback reads a ref — it can't see this state update.
      pinnedAttractionIdsRef.current = next;
      return next;
    });
  };

  // Manual "done" for the stop the walker is heading to — identical to having
  // walked past it, because it goes into the same visited set: struck through in
  // the list, and dropped from every later re-plan by `excludeVisited`.
  const skipAttraction = (attractionId: string) => {
    const visits = visitTrackerRef.current;
    if (!visits) return;
    // Idempotent by construction: a skip click racing a GPS fix for the same stop
    // only ever adds it once, in either order.
    visits.markVisited(attractionId);
    discoveryRef.current?.setState(attractionId, "visited");
    setVisitedAttractionIds([...visits.visitedIds]);
    // A pin on a stop that's done has nothing left to enforce.
    setPinnedAttractionIds((prev) => {
      if (!prev.includes(attractionId)) return prev;
      const next = prev.filter((id) => id !== attractionId);
      pinnedAttractionIdsRef.current = next;
      return next;
    });
  };

  // Keep PaceChecker in sync when settings change while a walk is active
  useEffect(() => {
    paceCheckerRef.current?.updateSettings(walkSettings);
    deviationMonitorRef.current?.updateSettings(walkSettings);
    // The rebuild runs out of a closure captured when the walk started, so it
    // has to read settings through a ref — otherwise turning auto-resume off
    // mid-walk wouldn't take effect until the next walk.
    walkSettingsRef.current = walkSettings;
  }, [walkSettings]);

  // Tear down the GPS watch, timers and in-flight searches if the page unmounts mid-walk
  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      hikeSearchTokenRef.current += 1;
      buildWalkRequestIdRef.current += 1;
      isUnmountedRef.current = true;
      paceCheckerRef.current?.stop();
      walkTrackerRef.current?.stop();
      walkTrackerRef.current = null;
      walkRecorderRef.current?.stop();
      if (paceConfirmTimeoutRef.current !== null) {
        clearTimeout(paceConfirmTimeoutRef.current);
      }
      if (deviationConfirmTimeoutRef.current !== null) {
        clearTimeout(deviationConfirmTimeoutRef.current);
      }
    };
  }, []);

  // Abandon any in-flight hike search when the user leaves the hike-search mode
  const changePlannerMode = (mode: PlannerMode) => {
    hikeSearchTokenRef.current += 1;
    setPlannerMode(mode);
  };

  // Leaving the advanced surface always lands back on the simple City Walk flow,
  // otherwise the simple view would keep rendering with `plannerMode` set to a
  // mode it no longer offers a switcher for.
  const closeAdvanced = () => {
    changePlannerMode("walk-companion");
    setIsAdvancedOpen(false);
  };

  const handleMapClick = (coordinates: Coordinates) => {
    if (plannerMode === "hike-search") {
      if (useMapClickForHikeOrigin) {
        setHikeSearchOriginInput({
          lat: coordinates.lat.toFixed(6),
          lng: coordinates.lng.toFixed(6),
        });
      }
      return;
    }

    if (plannerMode === "walk-companion") {
      // A tap must not move the walker's dot during a live walk.
      if (walkPhase === "walking") return;
      setMapClickedCoords(coordinates);
      setOriginIsHere(false);
      setCurrentPosition(coordinates);
      focusOn(coordinates, 16);
      return;
    }

    if (plannerMode !== "manual") {
      return;
    }

    if (clickMode === "add-waypoint") {
      addWaypoint({
        coordinates,
      });
      return;
    }

    const nextWaypoint = addWaypoint({
      coordinates,
      name: clickMode === "set-start" ? "Custom Start" : "Custom End",
    });

    if (clickMode === "set-start") {
      setStartWaypoint(nextWaypoint.id);
    } else {
      setEndWaypoint(nextWaypoint.id);
    }

    setClickMode("add-waypoint");
  };

  // The one card the walk HUD may show. A single slot: the walker takes in one
  // question at a time, so something decides which of these wins.
  let offRouteMode: "ask" | "notice" | null = null;
  let walkAlert: WalkAlert | null = null;
  if (walkMode) {
    if (rebuildingMidWalk && isWalkPlanLoading) {
      // The walk keeps running on the old route meanwhile; the walker can bail
      // out of the rebuild instead of waiting it out.
      walkAlert = {
        id: "rebuilding",
        tone: "info",
        title: walkCopy.rebuild[uiLang === "he" ? "he" : "en"].updating,
        body: isWalkPlanSlow ? walkCopy.rebuild[uiLang === "he" ? "he" : "en"].slow : undefined,
        actions: [
          {
            label: walkCopy.rebuild[uiLang === "he" ? "he" : "en"].keep,
            primary: true,
            onClick: () => cancelBuildRef.current?.(),
          },
        ],
      };
    } else if (selectedCallout) {
      // The walker asked about this place: it outranks everything but itself.
      const placePaceMin = walkInputRef.current?.walkingPaceMinPerKm ?? DEFAULT_PACE_MIN_PER_KM;
      const calloutPlace = selectedCallout.place;
      const calloutItem = discoveryRef.current?.collection.items.get(calloutPlace.id);
      const remainingWalkMin =
        walkStats?.timeToFinishMin ??
        Math.max(0, (walkInputRef.current?.availableMinutes ?? 0) - (walkStats?.elapsedMin ?? 0));
      const isPlanStop = (walkPlanRef.current?.orderedAttractions ?? []).some(
        (a) => a.id === calloutPlace.id,
      );
      const mayAdd = mayAddToWalk(
        calloutPlace.verification,
        isPlanStop ||
          canOfferAdd({
            lateralM: isOffRoute ? null : (calloutItem?.frame?.lateralM ?? null),
            fallbackDistanceM: selectedCallout.distanceM,
            speedMpm: 1000 / placePaceMin,
            remainingWalkMin,
            environment: discoveryRef.current?.environment ?? "urban",
          }),
      );
      const calloutWarning =
        calloutPlace.verification === "crowd-signal"
          ? walkCopy.discovery.en["warn.crowd"]
          : calloutPlace.verification === "detected"
            ? detectedNote(calloutPlace.tags)
            : undefined;
      walkAlert = {
        id: `visit-${selectedCallout.place.id}`,
        tone: "info",
        title: walkCopy.visit.title,
        subject: selectedCallout.place.name,
        body: walkCopy.visit.detour(
          detourMinutes(
            selectedCallout.distanceM,
            placePaceMin,
            selectedCallout.place.avgVisitMinutes,
          ),
        ),
        note: calloutWarning,
        actions: [
          ...(mayAdd
            ? [
                {
                  label: walkCopy.visit.add,
                  primary: true,
                  onClick: () => {
                    const place = selectedCallout.place;
                    dismissCallout(place.id);
                    addNearbyPlaceToWalk(place);
                  },
                },
              ]
            : []),
          {
            label: walkCopy.visit.notNow,
            primary: !mayAdd,
            onClick: () => dismissCallout(selectedCallout.place.id),
          },
        ],
      };
    } else if (deviationConfirmation) {
      // The question is the big centred card, not a sheet alert (`offRouteCard` below).
      offRouteMode = "ask";
      walkAlert = { id: "off-route-ask", tone: "alert", title: walkCopy.offRoute.askTitle, actions: [] };
    } else if (isOffRoute && !offRouteDismissed) {
      offRouteMode = "notice";
      walkAlert = { id: "off-route", tone: "alert", title: walkCopy.offRoute.title, actions: [] };
    } else if (paceConfirmation) {
      const slow = replanPaceDirection(paceConfirmation) === "slow";
      const pc = walkCopy.pace[uiLang === "he" ? "he" : "en"];
      walkAlert = {
        id: `pace-ask-${paceConfirmation}`,
        tone: "info",
        title: slow
          ? paceConfirmation === "full-stop"
            ? pc.askStill
            : pc.askSlow
          : pc.askFast,
        actions: [
          {
            label: slow ? pc.askSlowConfirm : pc.askFastConfirm,
            primary: true,
            onClick: () => {
              const reason = paceConfirmation;
              clearPaceConfirmation();
              if (!slow) addStopViaChat();
              else runPaceTriggeredRebuild(reason);
            },
          },
          {
            label: slow ? pc.askSlowDismiss : pc.askFastDismiss,
            onClick: clearPaceConfirmation,
          },
          ...(slow
            ? [
                {
                  label: pc.askMoreTime,
                  onClick: () => {
                    clearPaceConfirmation();
                    runExtendedTimeRebuild();
                  },
                },
              ]
            : []),
          ...(slow && isSignedIn
            ? [
                {
                  label: walkCopy.offRouteCard[uiLang === "he" ? "he" : "en"].talk,
                  onClick: () =>
                    walkChat.openWith(
                      uiLang === "he"
                        ? "אני לא מספיק בזמן. מה כדאי לקצר?"
                        : "I'm running short on time. What should we cut?",
                    ),
                },
              ]
            : []),
        ],
      };
    } else if (incomingPending(inbox.requests)[0]) {
      // A friend asks to walk together: one question, after the pace and route cards (plan 3.8).
      const rq = incomingPending(inbox.requests)[0];
      const he = uiLang === "he";
      const place = meetLabel(rq, meetNames, he ? "מקום ציבורי" : "A public place");
      const time = new Date(rq.meetAt).toLocaleTimeString(he ? "he-IL" : "en", { hour: "2-digit", minute: "2-digit" });
      walkAlert = {
        id: `walk-request-${rq.id}`,
        tone: "info",
        variant: "question",
        title: he ? `${rq.otherName} רוצה ללכת איתכם` : `${rq.otherName} wants to walk with you`,
        subject: `${place} · ${time}`,
        actions: [
          { label: he ? "אישור" : "Accept", primary: true, onClick: () => void withWalkClient((c) => respondToRequest(c, rq.id, true)).then(inbox.refresh) },
          { label: he ? "לא עכשיו" : "Not now", onClick: () => void withWalkClient((c) => respondToRequest(c, rq.id, false)).then(inbox.refresh) },
        ],
      };
    } else if (companion.card) {
      const q = companion.card;
      walkAlert = {
        id: q.id,
        tone: "info",
        variant: "question",
        icon: q.kind === "rain" ? "rain" : q.kind === "heat-water" ? "water" : q.kind === "sunset" ? "sunset" : "ask",
        title: q.title,
        // Weather is Open-Meteo data: credit it on the questions it drives.
        footnote:
          (q.kind === "heat-water" || q.kind === "rain") && companion.attribution
            ? companion.attribution
            : undefined,
        // "Not now" is the card's ✕, so it is not also a button.
        actions: q.answers
          .filter((a) => a.id !== q.notNowId)
          .map((a, i) => ({
            label: a.label,
            primary: i === 0,
            onClick: () => companion.answer(a.id),
          })),
        onDismiss: companion.dismiss,
        dismissLabel: uiLang === "he" ? "לא עכשיו" : "Not now",
        moreLabel: uiLang === "he" ? "עוד" : "More",
        // A fast walker's choice between close places: 2-3 answers named "add-place", each its own button.
        optionCount: q.kind === "pace-fast" ? q.answers.filter((a) => /^add\d?$/.test(a.id)).length : undefined,
      };
    } else if (shortcut.offer) {
      const o = shortcut.offer;
      const sc = shortcutCopy[uiLang];
      walkAlert = {
        id: o.id,
        tone: "info",
        icon: "shortcut",
        title: sc.title(o.stopName),
        body: sc.body(o.savingMin, Math.round(o.savingM)),
        actions: [
          { label: sc.accept, primary: true, onClick: () => void shortcut.accept() },
          { label: sc.keep, onClick: shortcut.dismiss },
        ],
      };
    } else if (paceMismatchOffer) {
      const pm = walkCopy.paceMismatch[uiLang === "he" ? "he" : "en"];
      const o = paceMismatchOffer;
      // At the pace on offer, is there time to spare? Then the card also offers to use it (a longer walk).
      const spare = spareAtPace(60 / o.measuredKmh);
      const canLengthen = spare !== null && spare >= PACE_MISMATCH_LENGTHEN_MIN_SPARE;
      walkAlert = {
        id: "pace-mismatch",
        tone: "info",
        icon: "pace",
        title: pm.title(o.measuredKmh),
        body: canLengthen ? `${pm.body(o.plannedKmh)} ${pm.spare(Math.round(spare))}` : pm.body(o.plannedKmh),
        actions: [
          ...(canLengthen
            ? [{ label: pm.updateAndLengthen(o.measuredKmh), primary: true, onClick: () => planAtPaceAndLengthen(60 / o.measuredKmh) }]
            : []),
          { label: pm.update(o.measuredKmh), primary: !canLengthen, onClick: () => rebaselinePace(60 / o.measuredKmh) },
          {
            label: pm.keep(o.plannedKmh),
            onClick: () => {
              paceMismatchRef.current?.decline();
              paceMismatchShownAtRef.current = null;
              setPaceMismatchOffer(null);
            },
          },
        ],
      };
    } else if (paceAdvisory) {
      const slow = paceAdvisory.kind === "slow";
      const pc = walkCopy.pace[uiLang === "he" ? "he" : "en"];
      // A fast walker is told which place would be added (and chooses only when the choice is real).
      const offers = slow ? [] : fastAddOptionsNow();
      const cost = (o: AddOffer) => Math.max(1, Math.round(o.costMin ?? o.detourMin));
      const addOffered = (id: string) => {
        setPaceAdvisory(null);
        const item = discoveryRef.current?.collection.items.get(id);
        if (item) void addPlaceToLiveWalk(item.attraction, item.detourMin);
        else showWalkNotice(walkCopy.notice[uiLang === "he" ? "he" : "en"].gone, "warn");
      };
      walkAlert = {
        id: `pace-${paceAdvisory.kind}`,
        tone: "info",
        icon: "pace",
        title: slow ? pc.slowTitle : pc.fastTitle,
        optionCount: offers.length,
        actions: [
          ...offers.map((o, i) => ({
            label:
              offers.length === 1
                ? companionText(uiLang, "answer.addNamed", { place: o.name, n: cost(o) })
                : companionText(uiLang, "answer.option1", { place: o.name, kind: o.category ?? "other", n: cost(o) }),
            primary: i === 0,
            onClick: () => addOffered(o.id),
          })),
          {
            label: slow ? pc.slowAction : pc.fastAction,
            primary: offers.length === 0,
            onClick: () => {
              setPaceAdvisory(null);
              if (slow) runPaceTriggeredRebuild("sustained-slow-pace");
              else if (offers.length > 0) runPaceTriggeredRebuild("sustained-fast-pace");
              else addStopViaChat();
            },
          },
          ...(slow
            ? [
                {
                  label: pc.slowKeepStops,
                  onClick: () => {
                    setPaceAdvisory(null);
                    runExtendedTimeRebuild();
                  },
                },
              ]
            : []),
          { label: pc.dismiss, onClick: () => setPaceAdvisory(null) },
        ],
      };
    } else if (litSwap && walkPlan === litSwap.plan) {
      const lc = walkCopy.lit[uiLang === "he" ? "he" : "en"];
      walkAlert = {
        id: "lit-swap",
        tone: "info",
        icon: "sunset",
        title: lc.title(Math.round(litSwap.extraMin)),
        actions: [
          { label: lc.keep, primary: true, onClick: () => setLitSwap(null) },
          {
            label: lc.restore,
            onClick: () => {
              applyLine(litSwap.original.plan, litSwap.original.geometry);
              setLitSwap(null);
            },
          },
        ],
      };
    } else if (
      // Walked to the end and every stop seen: ask, never end it for them.
      walkPhase === "walking" &&
      !isOffRoute &&
      !finishKeepWalking &&
      walkStats !== null &&
      walkStats.atRouteEnd === true &&
      (walkPlan?.orderedAttractions ?? []).every((a) => visitedAttractionIds.includes(a.id))
    ) {
      const fc = walkCopy.finished[uiLang === "he" ? "he" : "en"];
      walkAlert = {
        id: "walk-finished",
        tone: "info",
        icon: "finish",
        title: fc.title,
        actions: [
          { label: fc.finish, primary: true, onClick: handleEndWalk },
          { label: fc.keep, onClick: () => setFinishKeepWalking(true) },
        ],
      };
    }
  }

  const walkChat = useWalkChat({
    lang: uiLang === "he" ? "he" : "en",
    isSignedIn,
    freeChat: true,
    // The walk's own start: a reload mid-walk brings this walk's conversation back (and only this walk's).
    // eslint-disable-next-line react-hooks/refs
    walkKey: walkMode && walkBeganAtRef.current ? String(walkBeganAtRef.current) : null,
    previewProposal: previewProposalRoute,
    // The walker's own words set the walk's hard constraints on the device, before any model reads them.
    onWalkerText: (text) => applyPlanOps(opsFromText(text)),
    getContext: () => {
      const snap = getCompanionSnapshot();
      if (!snap) return null;
      // The lookup is on-device, so it is not gated on habit consent like the companion's.
      const route = companionRouteState();
      if (!route) return null;
      return {
        stops: snap.tick.remainingStops.map((st) => ({
          ...st,
          pinned: st.pinned === true,
          coordinates: walkPlanRef.current?.orderedAttractions.find((a) => a.id === st.id)?.coordinates,
        })),
        ...(planStateRef.current
          ? {
              plan: {
                sameStops: sameStops(planStateRef.current, visitTrackerRef.current?.visitedIds).map((x) => ({ id: x.id, name: x.name, pinned: false })),
                wire: planWire(planStateRef.current, Date.now()),
              },
            }
          : {}),
        amenities: chatAmenityItems(route.discovery),
        position: snap.tick.position,
        timing: walkStats
          ? (() => {
              const available = walkInputRef.current?.availableMinutes ?? 0;
              const planned = walkInputRef.current?.walkingPaceMinPerKm;
              const measured = latestPaceUpdateRef.current?.paceMinPerKm;
              const toKmh = (p?: number | null) => (p && p > 0 ? Math.round((60 / p) * 10) / 10 : null);
              return {
                elapsedMin: Math.round(walkStats.elapsedMin),
                remainingMin: walkStats.timeToFinishMin === null ? null : Math.round(walkStats.timeToFinishMin),
                availableMin: available,
                overBudget: walkStats.overBudget,
                plannedKmh: toKmh(planned),
                measuredKmh: toKmh(measured),
                spareMin:
                  available > 0 && walkStats.timeToFinishMin !== null
                    ? Math.round(available - walkStats.elapsedMin - walkStats.timeToFinishMin)
                    : null,
              };
            })()
          : undefined,
      };
    },
    onAction: (action) => {
      if (action.kind === "detour") {
        void runAmenityDetour(action.item.kind, getCompanionSnapshot(), action.item);
      } else if (action.kind === "drop") {
        runDropStopsRebuild([action.stopId], undefined, true);
      } else if (action.kind === "add-stop") {
        void addBestStop(action.radiusM);
      } else if (action.kind === "apply-changes") {
        runApplyChangesRebuild(action.adds, action.dropStopIds);
      } else if (action.kind === "proposal") {
        return approveProposal(action);
      } else if (action.kind === "add-place") {
        runAddPlaceRebuild(action.name, action.coordinates);
      } else if (action.kind === "set-pace") {
        rebaselinePace(action.minPerKm);
      } else if (action.kind === "rejoin") {
        // The same thing as the off-route card's Back to my route: onto the planned line, not to the start.
        void runLocalRejoin(false, { manual: true });
      } else if (action.kind === "ask-planner") {
        // Details + the planner chat with the walker's own words; they tap Send.
        setIsDetailsOpen(true);
        setChatOpen(true);
        setChatPrefill({ text: action.text, tick: Date.now() });
      } else {
        void runThemedOption("short");
      }
    },
  });

  // The newest card that is still open, with the route it was measured on: drawn dashed so approving is not blind.
  const cardLine = (() => {
    const stored = proposalPreviewRef.current;
    if (!walkMode || !stored?.plan.geometry) return null;
    const open = walkChat.messages.some((m) => !m.used && !m.superseded && m.actions.some((a) => a.kind === "proposal" && a.key === stored.key));
    return open ? { key: stored.key, geometry: stored.plan.geometry } : null;
  })();


  askForStopRef.current = () =>
    walkChat.openWith(
      walkSettingsRef.current.stopSuggestionMode === "ask"
        ? uiLang === "he"
          ? "תוסיף עצירה — קודם תשאל אותי איזה סוג מקום בא לי"
          : "Add a stop — first ask me what kind of place I want"
        : uiLang === "he"
          ? "תוסיף עצירה — תבחר אחת בשבילי"
          : "Add a stop — pick the best one for me",
    );

  // For the per-fix callout gate (a closure): is any card, or the options sheet, up?
  const optionsOffer = walkMode ? collapseFlow.offer : null;

  // The sheet's "next stop" line and its HALF state: the next unvisited stops and roughly how far each is.
  const upcomingStops = walkMode
    ? stopsAhead(waypoints, visitedAttractionIds)
    : [];
  const stopMinutes = (id: string): number | null => {
    // Measured from the matched segment plus the way back to the line; no number when the position is only
    // approximate, the walker is off the route, or the stop is behind.
    const meters = walkStats?.lowAccuracy ? null : stopMetersAhead[id];
    const pace = walkInputRef.current?.walkingPaceMinPerKm;
    return typeof meters === "number" && pace ? Math.max(1, Math.round((meters / 1000) * pace)) : null;
  };
  const nextStopInfo = upcomingStops[0] ? { name: upcomingStops[0].name, minutes: stopMinutes(upcomingStops[0].id) } : null;
  const sheetLang = uiLang === "he" ? "he" : "en";
  // Round 59: the opened walk sheet lists every stop (done, next with Skip, pin to keep), the stops a rebuild dropped
  // (each can be put back), then "On the way". All of them are the walk's existing actions.
  const halfHe = sheetLang === "he";
  const visitedSet = new Set(visitedAttractionIds);
  const doneCount = waypoints.filter((w) => visitedSet.has(w.id)).length;
  const halfContent = walkMode ? (
    <div className="r58-livehalf">
      <div className="r59-stopshead">
        <h3 className="r58-title">{halfHe ? "התחנות" : "Stops"}</h3>
        <span className="r58-quiet">{halfHe ? `${doneCount} מתוך ${waypoints.length} הושלמו` : `${doneCount} of ${waypoints.length} completed`}</span>
      </div>
      <ul className="r58-group r59-stops" data-testid="walk-half-stops">
        {waypoints.map((w, i) => {
          const done = visitedSet.has(w.id);
          const now = !done && w.id === upcomingStops[0]?.id;
          const pinned = pinnedAttractionIds.includes(w.id);
          const meters = done || walkStats?.lowAccuracy ? null : stopMetersAhead[w.id];
          return (
            <li key={w.id} className="r59-stop" data-done={done || undefined}>
              <span className="r59-num" aria-hidden>{done ? <R58Icon name="check" size="sm" /> : i + 1}</span>
              <span className="grow min-w-0">
                <span dir="auto" className="r59-stopname">{w.name.replace(/^\d+\.\s+/, "")}</span>
                <span className="r59-stopsub">
                  {done ? (halfHe ? "הושלמה" : "Done") : typeof meters === "number" ? formatDistance(meters, sheetLang, getUnits()) : null}
                </span>
              </span>
              {now ? (
                <button type="button" className="r59-chipbtn" onClick={() => skipAttraction(w.id)}>
                  {halfHe ? "דילוג" : "Skip"}
                </button>
              ) : null}
              {done ? null : (
                <button
                  type="button"
                  className="r59-pin"
                  aria-pressed={pinned}
                  aria-label={halfHe ? (pinned ? `ביטול הנעיצה של ${w.name}` : `נעיצת ${w.name}, כדי שלא תרד מההליכה`) : pinned ? `Unpin ${w.name}` : `Pin ${w.name} so it stays in the walk`}
                  onClick={() => toggleAttractionPin(w.id)}
                >
                  <R58Icon name="keep" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {lostStops.length > 0 ? (
        <>
          <h3 className="r58-title">{halfHe ? "ירדו מההליכה" : "Dropped from your walk"}</h3>
          <ul className="r58-group r59-stops">
            {lostStops.map((l) => (
              <li key={l.attraction.id} className="r59-stop">
                <span dir="auto" className="grow min-w-0 r59-stopname r59-light">{l.attraction.name}</span>
                <button type="button" className="r59-restore" onClick={() => recallDroppedStop(l.attraction.id)} aria-label={halfHe ? `להחזיר את ${l.attraction.name} להליכה` : `Put ${l.attraction.name} back in the walk`}>
                  <R58Icon name="refresh" size="sm" />
                  {halfHe ? "להחזיר" : "Put back"}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h3 className="r58-title">{halfHe ? "בדרך" : "On the way"}</h3>
      <Group icons>
        <Line icon="route" label={PLAN_COPY[sheetLang].routeBriefing} onClick={() => { setWalkMoreSub("brief"); setWalkMoreOpen(true); }} />
        <Line icon="tune" label={PLAN_COPY[sheetLang].walkSettings} onClick={() => { setWalkMoreSub("settings"); setWalkMoreOpen(true); }} />
      </Group>
    </div>
  ) : null;
  // The off-route card. `walkAlert` above still marks "a card is up" for the callout gate and the companion;
  // the card itself is drawn centred over the map by WalkHud, with the same three answers in both modes.
  const offRouteCard =
    walkMode && offRouteMode !== null && optionsOffer === null ? (
      <OffRouteCard
        mode={offRouteMode}
        lang={uiLang === "he" ? "he" : "en"}
        distanceM={offRouteMeters}
        hint={offRouteHint}
        busy={isFindingWayBack}
        countdown={
          offRouteMode === "ask" && deviationAskedAt !== null
            ? { askedAtMs: deviationAskedAt, durationMs: DEVIATION_CONFIRMATION_TIMEOUT_MS }
            : null
        }
        signedIn={isSignedIn}
        onBack={() => {
          if (offRouteMode === "ask") clearDeviationConfirmation();
          void runLocalRejoin(false, { manual: true });
        }}
        onBest={() => {
          if (offRouteMode === "ask") clearDeviationConfirmation();
          requestBestRoute();
        }}
        onTalk={() =>
          // Keep the card up: the walker may still tap an answer after talking.
          walkChat.openWith(
            uiLang === "he"
              ? "סטיתי מהמסלול ואני רוצה לבחור בעצמי מה לעשות (למשל להישאר על הכביש הזה, או שתחפש באינטרנט משהו עדכני בסביבה). שאל אותי מה אני רוצה ותבנה לפי זה."
              : "I've gone off the planned route and want to choose what happens (e.g. stay on this road, or look up something current nearby). Ask what I want and build the route around it.",
          )
        }
        onDismiss={() => {
          if (offRouteMode === "ask") clearDeviationConfirmation();
          dismissalRef.current.dismiss({ atMs: lastDeviationRef.current.atMs || Date.now(), deviationM: lastDeviationRef.current.deviationM });
          offRouteDismissedRef.current = true;
          setOffRouteDismissed(true);
          // Ten seconds to take it back: the card returns as a notice, with no new countdown.
          noticeSeqRef.current += 1;
          setWalkNotice({
            id: noticeSeqRef.current,
            text: walkCopy.notice[uiLang === "he" ? "he" : "en"].carryOn,
            tone: "ok",
            onUndo: () => {
              dismissalRef.current.clear();
              offRouteDismissedRef.current = false;
              setOffRouteDismissed(false);
              setWalkNotice(null);
            },
          });
        }}
      />
    ) : null;
  useEffect(() => {
    cardVisibleRef.current = walkAlert !== null || optionsOffer !== null;
    // WalkHud shows the options sheet over the alert, so a card under the sheet is not shown yet.
    if (walkAlert && optionsOffer === null && shortcut.offer && walkAlert.id === shortcut.offer.id) shortcut.markShown();
    companionQuestionUpRef.current = companion.card !== null;
  });
  // On a phone the idle Plan is the form alone (round 13); the map shows once there is a route or places to see, or when opened.
  // The other data credits that apply now, shown beside the routing credit below the map (the Google map draws none itself;
  // the Leaflet map adds its own to its attribution control).
  const mapCreditExtras = googleMap
    ? [
        ...(walkMode && callouts.some((a) => a.place.verification === "detected") ? [WORLDCOVER_ATTRIBUTION] : []),
        ...(walkMode && companion.attribution ? [companion.attribution] : []),
      ]
    : [];
  // The painted map names its own sources on the map itself, so the routing credit is only due once a routed line is drawn.
  const routedLine = (route?.geometry?.length ?? 0) > 1 || walkPreview !== null || Boolean(cardLine) || Boolean(optionsOffer);
  // On a phone the Plan map is the top block, above the chat and the form, from the first moment (and never in the live walk).
  const mapTop = !walkMode && !mapFull && !hubTab;
  // Round 36: the signed-in phone Plan is chat first (a short map strip, the chat under it). Signed out keeps the older page.
  const chatPlan = mapTop && isSignedIn;
  // An idle Plan (nothing planned, no tap on a place layer in this visit) shows the map but starts no Google search by itself:
  // its pills are not pressed and the layer stays quiet until a tap, which searches as it always did.
  const ratedQuiet = !walkMode && !walkPlan && !walkPreview && previewPlaces.length === 0 && !route?.geometry?.length && waypoints.length === 0 && ratedTap === 0;
  // The Plan map's "my location" dot follows the phone while that map is on screen (the walk tracker takes over in a walk).
  useFollowHere({ enabled: originIsHere && view === "plan" && !walkMode && !hubTab, onDot: setCurrentPosition });
  const mapOptionsCard = (
    <MapOptionsCard
      mapType={mapType}
      onMapType={setMapType}
      showMapType={googleMap}
      lang={uiLang === "he" ? "he" : "en"}
    />
  );
  const planLang = uiLang === "he" ? "he" : "en";
  // Map popups say how far a place is from the walker: they read the position this planner already has (no new request).
  // Only a position that is the walker's own counts: the phone's location as the start, or a walk under way. A start the walker
  // typed, searched or tapped on the map is not "where you are".
  const ownPosition = walkPhase === "walking" || originIsHere ? currentPosition : null;
  useEffect(() => {
    publishUserPosition(ownPosition);
  }, [ownPosition]);
  useEffect(() => {
    publishUserLang(planLang);
  }, [planLang]);
  // A stop that is no longer in the plan cannot stay picked.
  useEffect(() => {
    if (pickedStopId && !(walkPlan?.orderedAttractions ?? []).some((a) => a.id === pickedStopId)) setPickedStopId(null);
  }, [pickedStopId, walkPlan]);
  // Tapping a stop row: pick it (or unpick), bring the map card into view and ask the map to pan to the stop and open its popup.
  const pickStop = (stopId: string) => {
    const next = togglePick(pickedStopId, stopId);
    setPickedStopId(next);
    if (!next) return;
    setStopFocus((cur) => ({ id: next, seq: (cur?.seq ?? 0) + 1 }));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(".tk-plan-map")?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  };
  const planCopy = PLAN_COPY[planLang];
  // Walk details, signed in: the controls that used to be a long list sit under "More".
  const wm = walkMode && isSignedIn;
  const toggleStray = () => {
    const tracker = walkTrackerRef.current;
    if (!(tracker instanceof SimulatedWalkTracker)) return;
    if (tracker.isStraying) {
      tracker.returnToRoute();
      setIsSimulatedStray(false);
      setIsStrayLoading(false);
      setStrayNotice(null);
      return;
    }
    setIsStrayLoading(true);
    setStrayNotice(null);
    void toggleSimulatedStray(tracker, SIMULATED_STRAY_METERS).then((straying) => {
      setIsStrayLoading(false);
      setIsSimulatedStray(straying);
      setStrayNotice(tracker.strayMode === "synthetic" ? `No routed detour available (${tracker.lastDetourError}). Nudged ${SIMULATED_STRAY_METERS} m off the line instead.` : null);
    });
  };
  const setPaceDrift = (drift: "slow" | "fast" | null) => {
    const tracker = walkTrackerRef.current;
    if (!(tracker instanceof SimulatedWalkTracker)) return;
    setSimulatedPaceDriftState(setSimulatedPaceDrift(tracker, drift));
  };
  // Route ready: the header carries the totals once, the one Start and the Save.
  const readyPlan = isSignedIn && !walkMode && !isAdvancedOpen && walkPlan && walkPlan.orderedAttractions.length > 0 ? walkPlan : null;
  const planCardEl = readyPlan && !hubTab ? (
    <PlanCard
      lang={planLang}
      title={plainTitle(titleForWalk(stopsFromAttractions(readyPlan.orderedAttractions), new Date(), planLang))}
      meters={readyPlan.totalDistanceMeters}
      minutes={readyPlan.totalMinutes}
      stops={readyPlan.orderedAttractions.length}
      onOpen={walkPreview ? undefined : () => pickStop(readyPlan.orderedAttractions[0].id)}
    />
  ) : null;
  const planActionsEl = readyPlan && !hubTab ? (
    <PlanTicketActions
      startLabel={planCopy.startWalkShort}
      onStart={() => handleStartWalk()}
      startDisabled={isWalkPlanLoading}
      saveLabel={isSignedIn && savedWalkIdRef.current ? (walkBookmarked ? planCopy.saved : planCopy.save) : undefined}
      saved={walkBookmarked}
      onSave={() => {
        // A toggle: a second tap un-saves (the walk goes back to "planned").
        const next = !walkBookmarked;
        setWalkBookmarked(next);
        void savedWalkIdRef.current
          ?.then((id) => (id ? updateWalk(id, { status: next ? "saved" : "planned" }) : false))
          .then(() => setWalksVersion((v) => v + 1));
      }}
    />
  ) : null;
  const planHeader = (
    <div className="r35-ph">
      {!compact && (
        <PlanTopBar
          lang={planLang}
          onCity={() => {
            setIsAdvancedOpen(false);
            setOpenMoreTick((n) => n + 1);
            setStartTick((n) => n + 1);
          }}
        />
      )}
      {isAdvancedOpen ? <h1 dir="auto" className="r35-advtitle">{planCopy.advanced}</h1> : <h1 className="sr-only">{planCopy.where}</h1>}
    </div>
  );
  const directionSheet = optionsOffer ? (
    <DirectionOptionsSheet
      options={optionsOffer.options.map((o) => ({
        theme: o.theme,
        minutes: o.minutes,
        distanceM: o.distanceM,
        stopNames: o.stops.map((s) => s.attraction.name),
      }))}
      highlight={collapseFlow.highlight}
      onHighlight={collapseFlow.setHighlight}
      onChoose={chooseOption}
      onBack={backFromOptions}
    />
  ) : undefined;

  return (
    /* @container: every breakpoint below reacts to the frame's width, not the
       window's, so the embedded planner stacks and the expanded one splits.
       The flex row lives on the child, not here — an element can't match its
       own container query, so `@4xl:flex-row` would silently never fire. */
    <div className="tk-planner @container relative h-full w-full overflow-hidden bg-cream font-brand text-charcoal">
      {walkSettingsLoaded && consentChecked && walkSettings.learningConsent === "unset" ? (
        <ConsentGate
          lang={uiLang}
          onLanguage={(uiLanguage) => setWalkSettings({ uiLanguage })}
          onAnswer={(granted) =>
            setWalkSettings({
              learningConsent: granted ? "granted" : "declined",
              preferenceLearningEnabled: granted,
            })
          }
        />
      ) : null}
      {/* Round 58 desktop: one full-width top row (lockup at the start, the tab pill centred, the city chip at the end). */}
      {!walkMode && !hubTab && !mapFull ? <div data-testid="plan-deskbar" className="r58-deskbar hidden @3xl:block">{planHeader}</div> : null}
      <div className={`flex h-full w-full flex-col ${walkMode ? "@4xl:flex-row" : "@3xl:flex-row"}`}>
      {!walkMode && !hubTab && !mapFull ? <div data-testid="plan-header" className="order-none shrink-0 @3xl:hidden">{planHeader}</div> : null}
      {/* The aside stays mounted through a walk (form state survives). On a
          narrow frame it is hidden until "Details" lifts it as a bottom sheet;
          from @4xl up it is simply the sidebar it always was. */}
      {/* Phone Plan: the map card and the sheet scroll together (CSS in globals.css, `.tk-plan-scroll`); everywhere else this wrapper adds no box. */}
      <div className={`tk-plan-scroll${mapTop ? " is-phone-plan" : ""}${chatPlan ? " is-chat-plan" : ""}${mapTop && !isSignedIn ? " is-guest-plan" : ""}`}>
      {chatPlan ? (
        <div className="r58-deskhead">
          <h2>{planLang === "he" ? "תכנון הליכה" : "Plan a walk"}</h2>
          <button type="button" className="r58-round" aria-label={planLang === "he" ? "שיחות קודמות" : "Previous chats"} title={planLang === "he" ? "שיחות קודמות" : "Previous chats"} onClick={() => setChatsTick((n) => n + 1)}>
            <R58Icon name="history" />
          </button>
        </div>
      ) : null}
      {mapTop && isSignedIn && chatEmpty && !walkPlan && !isWalkPlanLoading ? (
        <div className="tk-host" data-testid="plan-host" data-lang={planLang}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/traike/guide-avatar.jpg" alt="" aria-hidden className="tk-guide-avatar dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/traike/guide-avatar-night.jpg" alt="" aria-hidden className="tk-guide-avatar hidden dark:block" />
          <p className="tk-host-bubble">{PLAN_COPY[planLang].hostHello}</p>
        </div>
      ) : null}
      <aside
        ref={asideRef}
        className={`isolate order-2 min-h-0 w-full flex-1 overflow-y-auto overscroll-contain ${mapTop ? "" : "border-t"} border-charcoal/10 ${
          walkMode
            ? "@4xl:relative @4xl:order-1 @4xl:h-full @4xl:w-[320px] @4xl:flex-none @4xl:border-t-0 @4xl:border-r"
            : "@3xl:relative @3xl:order-1 @3xl:h-full @3xl:w-[360px] @3xl:flex-none @3xl:border-t-0 @3xl:border-r"
        } @6xl:w-[400px] ${
          walksDuringWalk ? "hidden" : walkMode && !isDetailsOpen ? "hidden @4xl:block" : ""
        } ${mapFull && !walkMode ? "hidden @3xl:block" : ""} ${
          walkMode && isDetailsOpen
            ? "absolute inset-x-0 bottom-0 z-[700] max-h-[70%] flex-none rounded-t-2xl shadow-[0_-4px_20px_rgba(30,61,47,0.18)] @4xl:static @4xl:max-h-none @4xl:flex-1 @4xl:rounded-none @4xl:shadow-none"
            : "relative"
        } ${chatFull ? "!z-[860]" : ""} planner-sidebar ${bandScreen ? "tk-band-screen p-0 pb-6" : "p-[14px] pb-[26px] @4xl:p-[12px] @4xl:pb-[20px] @6xl:p-[14px] @6xl:pb-[26px]"}`}
        style={{
          width: hubTab ? "100%" : undefined,
          backgroundColor: bandScreen && !walkMode ? "var(--tk-pg-bg, var(--tk-cream))" : bandScreen || (walkMode && isSignedIn) ? "var(--tk-cream)" : "var(--tk-sidebar-bg)",
          backgroundImage: bandScreen || (walkMode && isSignedIn) ? "none" : "var(--tk-sidebar-img)",
          backgroundRepeat: "no-repeat",
          backgroundSize: "max(100%, 460px) auto",
          backgroundPosition: "right top",
          backgroundAttachment: "local",
        }}
      >
        {walkMode && isDetailsOpen && isSignedIn && nextStopInfo && (
          // The same deck the walk sheet draws; the chevron goes back to the walk.
          <div
            dir={uiLang === "he" ? "rtl" : "ltr"}
            className={`sticky z-20 mb-2 @4xl:hidden [&>[data-testid=walk-turn-deck]]:!mx-0 [&>[data-testid=walk-turn-deck]]:!px-4 [&>[data-testid=walk-turn-deck]]:!pt-4 ${bandScreen ? "top-0" : "-top-[14px] -mx-[14px] -mt-[14px]"}`}
          >
            <WalkTurnDeck
              label={walkCopy.hud.sheet[planLang].nextStop}
              name={nextStopInfo.name}
              minutes={nextStopInfo.minutes}
              minUnit={walkCopy.hud.sheet[planLang].minUnit}
              arriveLabel={walkCopy.hud.sheet[planLang].arrive}
              collapse={{ label: walkCopy.hud.sheet[planLang].backToWalk, onPress: () => setIsDetailsOpen(false) }}
            />
          </div>
        )}
        {walkMode && isDetailsOpen && !(isSignedIn && nextStopInfo) && (
          <div
            dir={uiLang === "he" ? "rtl" : "ltr"}
            className={`sticky z-20 flex justify-end border-b border-charcoal/10 bg-cream py-1.5 @4xl:hidden ${bandScreen ? "top-0 px-3" : "-top-[14px] -mx-[14px] -mt-[14px] mb-2 px-[14px]"}`}
          >
            <button
              type="button"
              onClick={() => setIsDetailsOpen(false)}
              className="flex min-h-[40px] items-center rounded-full border border-forest/20 bg-paper px-4 text-sm font-semibold text-forest shadow-tk-card"
            >
              {walkCopy.hud.sheet[uiLang === "he" ? "he" : "en"].backToWalk}
            </button>
          </div>
        )}
        {/* Round 14: from @3xl the header sits at the top of the sidebar; on a phone it is the screen's first row, above the map. */}

        {walksScreen && !walkParam && <WalksBand lang={uiLang === "he" ? "he" : "en"} summary={walksSummary} onNewRoute={isSignedIn && sideTab === "walks" && !walksEmpty ? () => { setSideTab("plan"); onNavigate?.("plan"); } : undefined} />}
        {hubTab && !walksScreen && (
          <div className="relative z-10 mx-auto mb-3 max-w-[440px]">
            <div aria-hidden className="pointer-events-none absolute -inset-x-4 top-0 -z-10 h-44 bg-[url('/images/traike/folded-map.svg')] bg-cover bg-center opacity-20" />
            <ScreenHeader title={uiLang === "he" ? "חברים" : "Friends"} />
          </div>
        )}
        {hubTab && !isSignedIn && (
          <div className="relative z-10 mx-auto max-w-[440px] space-y-3 px-4 py-6 text-center">
            <EmptyState image="signed-out.png" title={uiLang === "he" ? (view === "walks" ? "התחברו כדי לראות את ההליכות שלכם" : "התחברו כדי לראות את החברים שלכם") : view === "walks" ? "Log in to see your walks" : "Log in to see your friends"} />
            <Link href="/login" className={`${BTN} r58-hub-login`}>
              {uiLang === "he" ? "התחברות" : "Log in"}
            </Link>
          </div>
        )}
        {/* Round 13: outside a walk, everything below the header sits on one cream sheet that the header art melts into. */}
        <div className={walkMode ? "contents" : `relative z-10 bg-cream ${bandScreen ? "" : "-mx-[14px] -mb-[26px] before:pointer-events-none before:absolute before:inset-x-0 before:-top-10 before:h-10 before:bg-gradient-to-b before:from-transparent before:to-cream @4xl:-mx-[12px] @4xl:-mb-[20px] @6xl:-mx-[14px] @6xl:-mb-[26px]"}`}>
        {!walkMode && !hubTab && isAdvancedOpen ? (
          <button
            type="button"
            onClick={() => closeAdvanced()}
            aria-pressed
            title={uiLang === "he" ? "חזרה לבניית הליכה פשוטה" : "Back to the simple walk builder"}
            className="tk-bar relative z-10 w-full cursor-pointer text-start r58-simple-link"
          >
            <span>{PLAN_COPY[uiLang === "he" ? "he" : "en"].simple}</span>
            <CollapseIcon className="h-4 w-4" />
          </button>
        ) : null}
        <div className={`relative z-10 ${walksScreen ? "tk-page" : "mx-auto w-full max-w-[440px]"} ${hubTab && !isSignedIn ? "hidden " : ""}${walkMode ? "flex flex-col gap-[15px]" : `space-y-[15px] px-4 pb-6 ${walksScreen ? "r34-end pt-1" : bandScreen ? "pt-0" : ""}`}`}>
          {!walkMode && !hubTab && !isAdvancedOpen && googleMap && (!view || view === "plan") ? (
            <button
              type="button"
              onClick={() => setExploreOpen("plan")}
              className="tk-shadow-card hidden h-16 w-full items-center gap-3 @3xl:flex rounded-[10px] bg-terra px-3 text-start text-[#FFF7EC] shadow-[0_2px_0_var(--tk-lip)]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/traike/accessories/binoculars.png" alt="" aria-hidden className="h-12 w-12 flex-none object-contain [filter:drop-shadow(0_3px_5px_rgba(40,15,5,.35))]" />
              <span className="flex-1 font-app-serif text-[19px] font-semibold">{uiLang === "he" ? "מה יש סביבי" : "What's around"}</span>
              <span aria-hidden className="text-[22px] leading-none">{uiLang === "he" ? "‹" : "›"}</span>
            </button>
          ) : null}
          {isAdvancedOpen && (
            <Card className="space-y-2 r58-modes">
              <div className="text-sm font-semibold text-forest">{uiLang === "he" ? "סוג תכנון" : "Planning mode"}</div>
              <div className="grid grid-cols-3 gap-2">
                <Button
                  variant={plannerMode === "manual" ? "primary" : "secondary"}
                  onClick={() => changePlannerMode("manual")}
                >
                  {uiLang === "he" ? "ידני" : "Manual"}
                </Button>
                <Button
                  variant={plannerMode === "hike-search" ? "primary" : "secondary"}
                  onClick={() => changePlannerMode("hike-search")}
                >
                  {uiLang === "he" ? "שביל" : "Hike"}
                </Button>
                <Button
                  variant={plannerMode === "walk-companion" ? "primary" : "secondary"}
                  onClick={() => changePlannerMode("walk-companion")}
                >
                  {uiLang === "he" ? "הליכה בעיר" : "City Walk"}
                </Button>
              </div>
            </Card>
          )}

          {isAdvancedOpen && plannerMode === "manual" ? (
            <>
              <PlaceSearch
                onSelectPlace={(place) => {
                  addWaypoint({
                    coordinates: place.coordinates,
                    name: place.name,
                  });
                  focusOn(place.coordinates, 14);
                }}
              />

              <Card className="space-y-2">
                <div className="text-sm font-semibold text-forest">Map click mode</div>
                <div className="grid grid-cols-3 gap-2">
                  <Button
                    variant={clickMode === "add-waypoint" ? "primary" : "secondary"}
                    onClick={() => setClickMode("add-waypoint")}
                  >
                    Add
                  </Button>
                  <Button
                    variant={clickMode === "set-start" ? "primary" : "secondary"}
                    onClick={() => setClickMode("set-start")}
                  >
                    Start
                  </Button>
                  <Button
                    variant={clickMode === "set-end" ? "primary" : "secondary"}
                    onClick={() => setClickMode("set-end")}
                  >
                    End
                  </Button>
                </div>
              </Card>

              <WaypointList
                waypoints={waypoints}
                onRename={(id, name) => updateWaypoint(id, { name })}
                onToggleRequired={toggleRequired}
                onSetStart={setStartWaypoint}
                onSetEnd={setEndWaypoint}
                onDelete={removeWaypoint}
                onReorder={reorderWaypoints}
                onSetTimeWindow={setWaypointTimeWindow}
              />

              <ConstraintPanel
                constraints={constraints}
                isCalculating={isLoading}
                onToggleMaxDistance={toggleMaxDistance}
                onSetMaxDistanceKm={setMaxDistanceKm}
                onToggleTimeWindows={toggleTimeWindows}
                onSetDefaultTimeWindow={setDefaultTimeWindow}
                onToggleFixedStartEnd={toggleFixedStartEnd}
                onCalculateRoute={() => {
                  void calculateRoute(waypoints, constraints);
                }}
              />
            </>
          ) : !isAdvancedOpen || plannerMode === "walk-companion" ? (
            <>
              {isSignedIn && !walkMode && view === undefined && <SideTabs value={sideTab} onChange={setSideTab} friendsBadge={sideTab === "friends" ? 0 : friendRequests} />}
              {isSignedIn && !walkMode && view === "walks" && !walkParam && (
                <WalksTabs
                  lang={uiLang === "he" ? "he" : "en"}
                  value={walksSegment === "history" ? "walked" : "saved"}
                  summary={walksSummary}
                  onChange={(id) => {
                    if (id === "friends") onNavigate?.("social");
                    else chooseWalksTab(id === "walked" ? "history" : "saved");
                  }}
                />
              )}
              {isSignedIn && !walkMode && sideTab === "walks" && (
                <ScreenBoundary name="my-walks" {...guard}><MyWalksPanel
                  segment={view === "walks" ? walksSegment : undefined}
                  lang={uiLang === "he" ? "he" : "en"}
                  onNewRoute={() => {
                    setSideTab("plan");
                    onNavigate?.("plan");
                  }}
                  onEmptyChange={setWalksEmpty}
                  isSignedIn={isSignedIn}
                  refreshKey={walksVersion}
                  previewId={walkPreview?.id ?? null}
                  onShowOnMap={showWalkOnMap}
                  onOpenOnMap={(walk) => {
                    // From a walk's detail page: draw it and go to the map screen, where it can be seen.
                    showWalkOnMap(walk);
                    setSideTab("plan");
                    onNavigate?.("plan");
                  }}
                  onWalkAgain={walkAgainFromSaved}
                  onEditAsNew={(walk) => {
                    // The stops open as a fresh draft: building it saves a new walk, the original stays as it is.
                    const { input, attractions, routeRules } = rebuildFromSaved(walk);
                    setSideTab("plan");
                    onNavigate?.("plan");
                    void handleBuildWalk(input, { keepAttractions: attractions, fixedOrder: true, routeRules: routeRules as AssistantBuild["routeRules"] });
                  }}
                /></ScreenBoundary>
              )}
              {isSignedIn && !walkMode && view === "walks" && sideTab === "places" && (
                <button type="button" onClick={() => chooseWalksTab(walksSegment)} className="tk-bar w-full cursor-pointer">
                  <span>{uiLang === "he" ? "חזרה למסלולים" : "Back to walks"}</span>
                  <span aria-hidden className="rtl:-scale-x-100">‹</span>
                </button>
              )}
              {isSignedIn && !walkMode && sideTab === "places" && <ScreenBoundary name="saved-places" {...guard}><SavedPlacesTab isSignedIn={isSignedIn} /></ScreenBoundary>}
              {isSignedIn && !walkMode && view === "walks" && sideTab === "walks" && !walkParam && (
                <button type="button" onClick={() => chooseWalksTab("places")} className="r36-lnk">
                  <R58Icon name="pin" />
                  <span>{uiLang === "he" ? "מקומות שמורים" : "Saved places"}</span>
                  <R58Icon name="next" size="sm" className="r58-fwd mute" />
                </button>
              )}
              {isSignedIn && !walkMode && sideTab === "friends" && <ScreenBoundary name="friends" {...guard}><FriendsPanel
                  expanded
                  onPlan={planSharedWalk}
                /></ScreenBoundary>}
              {/* "contents" keeps the plan column's layout; hidden keeps the chat and form mounted. */}
              <div className={sideTab === "plan" || !isSignedIn || walkMode ? "contents" : "hidden"}>
              {!walkMode && !isSignedIn && walkPhase === "planned" && showsVersionBar(versions) && (
                <PlanVersionsBar
                  items={versions.items}
                  currentId={versions.currentId}
                  lang={uiLang === "he" ? "he" : "en"}
                  disabled={isWalkPlanLoading}
                  onSelect={switchToVersion}
                />
              )}
              {/* What the mid-walk rebuilds took, and one tap to get it back.
                  Walking only, like the stops list — recall is a rebuild, and
                  `midWalkRebuildState` only answers while a tracker is alive.
                  Moved above `WalkCompanionPanel` 2026-08-24: the build form
                  below (location, time, radius, pace, interests, settings) is
                  the same one already used to build this walk, and while
                  walking it is the least useful thing on the screen — placing
                  a cut stop underneath the whole form meant scrolling past
                  it on a narrow screen to notice anything was lost. */}
              {walkPhase === "walking" && (
                <WalkSlot walking={walkMode} order={13}>
                <div className={wm ? "flex gap-2" : "contents"}>
                {wm ? (
                  <button type="button" data-testid="walk-more-open" aria-haspopup="dialog" aria-expanded={walkMoreOpen} onClick={() => setWalkMoreOpen(true)} className="tk-btn tk-btn-secondary shrink-0 !w-auto gap-2 !px-3">
                    {PLAN_COPY[planLang].more} <span aria-hidden>···</span>
                  </button>
                ) : null}
                <Button
                  variant="secondary"
                  fullWidth
                  // Also off while a collapse is pending or its options are up:
                  // a second request would replace the sheet the walker is reading.
                  disabled={
                    collapseFlow.loading ||
                    collapseFlow.offer !== null ||
                    collapseFlow.isCollapsed()
                  }
                  onClick={() => {
                    setIsDetailsOpen(false);
                    collapseFlow.offerDifferent();
                  }}
                >
                  {collapseFlow.loading
                    ? wm ? planCopy.differentLoading : walkCopy.discovery.text("en", "options.loading")
                    : wm ? planCopy.different : walkCopy.discovery.text("en", "options.different")}
                </Button>
                </div>
                </WalkSlot>
              )}
              {walkPhase === "walking" && voiceSupported && !wm && (
                <WalkSlot walking={walkMode} order={52}>
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    writeTtsOptIn(!voiceOn);
                    setVoiceOn(!voiceOn);
                  }}
                >
                  {companionText(uiLang, voiceOn ? "ui.voiceOn" : "ui.voiceOff")}
                </Button>
                </WalkSlot>
              )}
              {walkPhase === "walking" && (
                <WalkSlot walking={walkMode} order={12}>
                  <DroppedStopsPanel
                    stops={lostStops}
                    onRecall={recallDroppedStop}
                    onDismiss={() => setLostStops([])}
                    lang={uiLang === "he" ? "he" : "en"}
                  />
                </WalkSlot>
              )}
              {walkMode && previousPlan !== null && (
                <WalkSlot walking order={14}>
                  <Button variant="secondary" fullWidth onClick={handleRevertPlan}>
                    {walkCopy.hud.sheet[uiLang === "he" ? "he" : "en"].backToPlan}
                  </Button>
                </WalkSlot>
              )}
              {/* Signed-in users build through the assistant chat only; the form returns once a plan exists. */}
              {(!isSignedIn || walkPhase !== "idle") && (
              <div className={walkMode ? "hidden" : "contents"}>
              <WalkCompanionPanel
                promptSlot={
                  !walkMode && !isSignedIn ? (
                    <PlacePromptPanel
                      lang={uiLang === "he" ? "he" : "en"}
                      findRef={findPromptRef}
                      onTextChange={setPromptText}
                      nearLocation={currentPosition ?? mapClickedCoords}
                      acceptedAttractions={promptAttractions}
                      onAcceptAttractions={setPromptAttractions}
                      onPreview={(coordinates) => focusOn(coordinates, 16)}
                      onFoundPlacesChange={setPreviewPlaces}
                      onDurationDetected={setPromptDurationMinutes}
                      onMaxEndDistanceDetected={setPromptMaxEndDistanceKm}
                      onSearchRadiusDetected={setPromptSearchRadiusKm}
                      onStopCountDetected={setPromptStopCount}
                      onNotableOnlyDetected={setPromptNotableOnly}
                      onOriginDetected={setPromptOrigin}
                      learnPreferences={walkSettings.preferenceLearningEnabled}
                      persistHistory={
                        walkSettings.historyPersistenceEnabled &&
                        walkSettings.learningConsent === "granted"
                      }
                      isSignedIn={isSignedIn}
                      fillRemainingTime={fillPromptWalk}
                      onFillRemainingTimeChange={setFillPromptWalk}
                    />
                  ) : null
                }
                lang={uiLang === "he" ? "he" : "en"}
                openMoreTick={openMoreTick}
                moreSlot={mapOptionsCard}
                chatOnly={isSignedIn}
                isSignedIn={isSignedIn}
                isLoading={isWalkPlanLoading}
                onBuildWalk={(input) => {
                  // One button builds. Words typed in the request box and not yet sent are sent first (the walker then
                  // sees what was found and presses Build again); places already found are used as they are.
                  let accepted = promptAttractions;
                  if (!isSignedIn && !accepted) {
                    if (promptText.trim()) {
                      void findPromptRef.current?.();
                      return;
                    }
                    if (previewPlaces.length > 0) {
                      accepted = previewPlaces;
                      setPromptAttractions(previewPlaces);
                    }
                  }
                  void handleBuildWalk(
                    input,
                    // Only when the walker ticked the box. Leftover time on its
                    // own is not a reason to insert more stops.
                    promptWalkBuildOptions(accepted, fillPromptWalk),
                  );
                }}
                walkSettings={walkSettings}
                onWalkSettingsChange={setWalkSettings}
                mapClickedCoords={mapClickedCoords}
                suggestedMinutes={promptDurationMinutes}
                suggestedMaxEndDistanceKm={promptMaxEndDistanceKm}
                suggestedSearchRadiusKm={promptSearchRadiusKm}
                suggestedOrigin={promptOrigin}
                suggestedPace={suggestedPace}
                suggestedCategories={suggestedCategories}
                onLocationDetected={(coords) => {
                  setOriginIsHere(true);
                  setCurrentPosition(coords);
                  focusOn(coords, 16);
                }}
                walkPlanReady={walkPhase === "planned" || walkPhase === "walking"}
                onStartWalk={handleStartWalk}
                onStopWalk={handleEndWalk}
                onRevertPlan={handleRevertPlan}
                canRevertPlan={previousPlan !== null}
                isWalking={walkPhase === "walking"}
              />
              </div>
              )}
              {walkPhase === "planned" && planNotice && (
                isSignedIn ? (
                  <div role="status" className="tk-note -mx-4">
                    <span>{planNotice.text}</span>
                    {planNotice.onUndo && (
                      <button type="button" onClick={planNotice.onUndo} className="tk-btn tk-btn-secondary tk-btn-sm !w-auto shrink-0">
                        {walkCopy.notice[uiLang === "he" ? "he" : "en"].undo}
                      </button>
                    )}
                  </div>
                ) : (
                <Card className={`space-y-2 ${planNotice.tone === "warn" ? "border-amber-300! bg-amber-50!" : ""}`}>
                  <p className="text-sm">{planNotice.text}</p>
                  {planNotice.onUndo && (
                    <Button variant="secondary" onClick={planNotice.onUndo}>
                      {walkCopy.notice[uiLang === "he" ? "he" : "en"].undo}
                    </Button>
                  )}
                </Card>
                )
              )}
              {/* Pinned stop no longer fits the remaining time — ask, don't drop it */}
              {pinnedTimeWarning && (
                <Card className="space-y-2 border-amber-300! bg-amber-50!">
                  <p className="text-sm text-amber-800">{pinnedTimeWarning}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => setPinnedTimeWarning(null)}
                    >
                      Keep going
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        const orig = walkInputRef.current;
                        if (!orig) return;
                        void handleBuildWalk(
                          {
                            ...orig,
                            availableMinutes: orig.availableMinutes + 15,
                          },
                          {
                            autoResume: true,
                            keepAttractions: walkPlanRef.current?.orderedAttractions,
                            pinnedIds: pinnedAttractionIdsRef.current,
                          },
                        );
                      }}
                    >
                      + 15 min
                    </Button>
                  </div>
                </Card>
              )}
              {/* Geometry warning banner (LOW-4) */}
              {walkPlan?.warnings?.some((w) => w.includes("geometry")) && (
                <Card>
                  <p className="text-sm text-amber-700">
                    We couldn&apos;t draw the walking route for this plan, so
                    live walking isn&apos;t available right now.
                  </p>
                </Card>
              )}
              {/* Everything else the planner relaxed, could not check, or could not honour — never silent. */}
              {(walkPlan?.warnings ?? []).filter((w) => !w.includes("geometry")).length > 0 && (
                <Card>
                  <ul className="space-y-1 text-sm text-amber-700">
                    {(walkPlan?.warnings ?? []).filter((w) => !w.includes("geometry")).map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Card>
              )}
              {!wm ? (
              <WalkSlot walking={walkMode} order={81}>
              <WalkRecordingPanel
                isRecording={isRecording}
                pointCount={recordedPointCount}
                onDownload={() => {
                  const points = walkRecorderRef.current?.getPoints() ?? [];
                  if (points.length > 0) downloadGpx(points, uiLang === "he" ? "ההליכה-שלי" : "My Walk", walkPlan?.orderedAttractions ?? []);
                }}
                onDownloadCsv={() => {
                  const points = walkRecorderRef.current?.getPoints() ?? [];
                  if (points.length > 0) downloadCsv(points, walkPlan?.orderedAttractions ?? [], uiLang === "he" ? "ההליכה-שלי" : "My Walk");
                }}
              />
              </WalkSlot>
              ) : null}
              {walkPhase === "walking" && !wm && (
                <WalkSlot walking={walkMode} order={53}>
                  <Button variant="secondary" fullWidth onClick={() => setShowWalkedPath((v) => !v)}>
                    {uiLang === "he"
                      ? showWalkedPath ? "הסתר את הדרך שהלכתי" : "הצג את הדרך שהלכתי"
                      : showWalkedPath ? "Hide the path I walked" : "Show the path I walked"}
                  </Button>
                </WalkSlot>
              )}
              {walkPhase === "walking" && walkPlan && (
                <WalkSlot walking={walkMode} order={11}>
                <AttractionDistancesPanel
                  attractions={walkPlan.orderedAttractions}
                  attractionDistances={attractionDistances}
                  pinnedIds={pinnedAttractionIds}
                  onTogglePin={toggleAttractionPin}
                  visitedIds={visitedAttractionIds}
                  onSkip={skipAttraction}
                  lang={uiLang === "he" ? "he" : "en"}
                  rows={wm}
                />
                </WalkSlot>
              )}
              {/* Loading skeleton while plan is being built (MEDIUM-5) */}
              {isWalkPlanLoading && (
                <Card className="space-y-2">
                  <div className="space-y-2 animate-pulse">
                    <div className="h-4 w-1/2 rounded bg-charcoal/15" />
                    <div className="h-3 w-full rounded bg-cream" />
                    <div className="h-3 w-5/6 rounded bg-cream" />
                    <div className="h-3 w-4/6 rounded bg-cream" />
                  </div>
                  {/* A wide radius with several stops runs a minute or more.
                      Said out loud, because a skeleton that has been pulsing
                      for half a minute reads as broken. */}
                  {isWalkPlanSlow && (
                    <p role="status" className="text-[13px] text-charcoal/60">
                      {uiLang === "he"
                        ? "עדיין בונים — זה לוקח יותר מהרגיל."
                        : "Still building — this one's taking longer than usual. Lots of stops or a wide radius means more places to check."}
                    </p>
                  )}
                </Card>
              )}
              {/* Retry affordance when plan is infeasible or attractions were dropped (MEDIUM-5) */}
              {!isWalkPlanLoading && walkPlan && lastWalkInput && (
                // A pinned stop can make a non-empty plan infeasible — that case has
                // its own prompt above, so don't claim nothing fit.
                (walkPlan.orderedAttractions.length === 0 ||
                  walkPlan.droppedAttractions.length > 0) && (
                  <Card className="space-y-2">
                    <p className="text-sm text-amber-700">
                      {uiLang === "he"
                        ? walkPlan.orderedAttractions.length === 0
                          ? "אין עצירות שנכנסות בזמן."
                          : `רק ${walkPlan.orderedAttractions.length} מתוך ${walkPlan.orderedAttractions.length + walkPlan.droppedAttractions.length} עצירות נכנסו`
                        : walkPlan.orderedAttractions.length === 0
                          ? "No attractions fit your time budget."
                          : `Only ${walkPlan.orderedAttractions.length} of ${walkPlan.orderedAttractions.length + walkPlan.droppedAttractions.length} attractions fit — expand time or radius?`}
                    </p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void handleBuildWalk({
                          ...lastWalkInput,
                          availableMinutes: lastWalkInput.availableMinutes + 15,
                        });
                      }}
                    >
                      {uiLang === "he" ? "‎+15 דק׳ ולנסות שוב" : "+ 15 min and retry"}
                    </Button>
                  </Card>
                )
              )}
              {walkPhase !== "walking" && !isWalkPlanLoading && walkPlan && (
                <HabitHintChip
                  hints={habitHints}
                  lang={uiLang}
                  onDismiss={(habit) =>
                    setHabitHints((prev) => prev.filter((h) => h.habit !== habit))
                  }
                />
              )}
              {/* While walking, the stops list in "The walk" replaces the plan card. */}
              {/* Round 36: the ready plan card sits in the chat, between the exchange and the stops (phone only; the desktop sidebar has its own results). */}
              {planCardEl ? <div className="contents">{planCardEl}</div> : null}
              <div className={walkMode ? "hidden" : "contents"}>
                <WalkPlanResults
                  plan={walkPlan}
                  error={walkPlanError}
                  community={communityAggregates}
                  lang={uiLang}
                  comfort={
                    comfort && comfort.plan === walkPlan
                      ? {
                          alleys: comfort.alleys,
                          extraMin: comfort.extraMin,
                          onRestore: () => {
                            sendTasteEvent(choiceRefRef.current, "comfort_revert");
                            showPlan(comfort.original.plan, comfort.original.geometry, true);
                            noteVersion(true);
                            setComfort(null);
                          },
                        }
                      : null
                  }
                  comfortDebug={comfortDebug}
                  pickedId={pickedStopId}
                  onPick={walkPlan && !walkPreview ? pickStop : undefined}
                  list={
                    isSignedIn
                      ? {
                          onRemove: walkPlan && !walkPreview ? removeStopFromMap : undefined,
                          versions:
                            walkPhase === "planned" && showsVersionBar(versions) ? (
                              <PlanVersionStepper items={versions.items} currentId={versions.currentId} lang={uiLang === "he" ? "he" : "en"} disabled={isWalkPlanLoading} onSelect={switchToVersion} />
                            ) : undefined,
                        }
                      : undefined
                  }
                />
              </div>
              {planActionsEl}
              {walkPhase !== "walking" && !isSignedIn && (walkPlan || isSimulating) && (
                <label className="@container relative flex h-[36px] cursor-pointer items-center gap-[9px] overflow-hidden rounded-[10px] border border-dashed border-[#dccdb9] bg-tk-card ps-[14px] pe-[12px] text-[13px] leading-none text-[#1d1712] shadow-tk-card">
                  <input
                    type="checkbox"
                    checked={isSimulating}
                    onChange={(e) => setIsSimulating(e.target.checked)}
                    className="h-[18px] w-[18px] shrink-0 accent-tk-check"
                  />
                  {uiLang === "he" ? "הדמיית הליכה (פי 10)" : "Simulate this walk (10× speed)"}
                  <svg aria-hidden viewBox="0 0 186 34" className="pointer-events-none absolute end-[55px] top-[calc(50%+2px)] hidden h-[15px] w-[83px] -translate-y-1/2 rtl:-scale-x-100 @min-[346px]:block">
                    <path d="M3 27C40 33 62 8 100 13S150 30 183 6" fill="none" stroke="#d4b499" strokeWidth={3} strokeDasharray="7 7" strokeLinecap="round" />
                  </svg>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/images/traike/footprints.svg" alt="" aria-hidden className="pointer-events-none absolute end-[30px] top-1/2 h-[17px] w-auto -translate-y-1/2 -rotate-[62deg]" />
                </label>
              )}
              {/* The off-route chain has no other way to be seen working: real
                  GPS drift is not something you can ask for on demand, and the
                  simulator only ever walked the route's own geometry. This
                  moves the reported position, so what fires downstream is the
                  real detector on a real position stream. */}
              {walkPhase === "walking" && isSimulating && !wm && (
                <div style={walkMode ? { order: 83 } : undefined} className="space-y-2 rounded-[10px] border border-dashed border-charcoal/20 bg-paper px-3 py-2">
                  <p className="text-[13px] text-charcoal/60">
                    {isStrayLoading
                      ? "Finding a real side street to wander down…"
                      : isSimulatedStray
                        ? (strayNotice ??
                          "Walking a detour off the planned line.")
                        : "Send the simulated walker off the planned line to exercise the off-route warning."}
                  </p>
                  <Button
                    variant="secondary"
                    fullWidth
                    disabled={isStrayLoading}
                    onClick={() => {
                      const tracker = walkTrackerRef.current;
                      if (!(tracker instanceof SimulatedWalkTracker)) return;

                      if (tracker.isStraying) {
                        tracker.returnToRoute();
                        setIsSimulatedStray(false);
                        setIsStrayLoading(false);
                        setStrayNotice(null);
                        return;
                      }

                      setIsStrayLoading(true);
                      setStrayNotice(null);
                      void toggleSimulatedStray(
                        tracker,
                        SIMULATED_STRAY_METERS,
                      ).then((straying) => {
                        setIsStrayLoading(false);
                        setIsSimulatedStray(straying);
                        setStrayNotice(
                          tracker.strayMode === "synthetic"
                            ? `No routed detour available (${tracker.lastDetourError}). Nudged ${SIMULATED_STRAY_METERS} m off the line instead.`
                            : null,
                        );
                      });
                    }}
                  >
                    {isStrayLoading
                      ? "Routing a detour…"
                      : isSimulatedStray
                        ? "Rejoin the route"
                        : `Stray ${SIMULATED_STRAY_METERS} m off route`}
                  </Button>
                </div>
              )}
              {/* The pace side of the same problem: the re-plan trigger needs a
                  15-minute average to be off plan, which no amount of clicking
                  can produce by hand. This walks the route at the wrong speed
                  for it, so the real ReplanTrigger measures a real drift off a
                  real position stream. At 10× that is ~90 seconds of watching. */}
              {walkPhase === "walking" && isSimulating && !wm && (
                <div style={walkMode ? { order: 83 } : undefined} className="space-y-2 rounded-[10px] border border-dashed border-charcoal/20 bg-paper px-3 py-2">
                  <p className="text-[13px] text-charcoal/60">
                    {simulatedPaceDrift === null
                      ? "Walk the route at the wrong speed for it to exercise the pace re-plan. Takes about 90 seconds to trigger."
                      : `Walking ${simulatedPaceDrift === "slow" ? "60% slower" : "40% faster"} than planned.`}
                  </p>
                  <div className="flex gap-2">
                    {(["slow", "fast", null] as const).map((drift) => (
                      <Button
                        key={drift ?? "normal"}
                        variant="secondary"
                        fullWidth
                        onClick={() => {
                          const tracker = walkTrackerRef.current;
                          if (!(tracker instanceof SimulatedWalkTracker)) return;

                          setSimulatedPaceDriftState(
                            setSimulatedPaceDrift(tracker, drift),
                          );
                        }}
                      >
                        {drift === "slow"
                          ? "Slow pace"
                          : drift === "fast"
                            ? "Fast pace"
                            : "Normal pace"}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {(walkMode && !wm) || (!isSignedIn && (walkPlan || trailBriefing || isTrailBriefingLoading || trailBriefingError)) ? (
                <WalkSlot walking={walkMode} order={31}>
                  <TrailIntelligencePanel
                    report={trailBriefing}
                    isLoading={isTrailBriefingLoading}
                    error={trailBriefingError}
                  />
                </WalkSlot>
              ) : null}
              {walkMode && (
                <>
                  {!wm ? (
                    <>
                  <WalkSectionTitle walking order={10}>{walkCopy.hud.sheet[uiLang === "he" ? "he" : "en"].sections.walk}</WalkSectionTitle>
                  <WalkSectionTitle walking order={30}>{walkCopy.hud.sheet[uiLang === "he" ? "he" : "en"].sections.conditions}</WalkSectionTitle>
                  <WalkSectionTitle walking order={50}>{walkCopy.hud.sheet[uiLang === "he" ? "he" : "en"].sections.display}</WalkSectionTitle>
                  <WalkSectionTitle walking order={80}>{walkCopy.hud.sheet[uiLang === "he" ? "he" : "en"].sections.about}</WalkSectionTitle>
                  <WalkSlot walking order={51}>
                    <DisplaySection id="walk-details-display" mapType={mapType} onMapType={setMapType} showMapType={googleMap} lang={uiLang === "he" ? "he" : "en"} />
                  </WalkSlot>
                  <WalkSlot walking order={70}>
                    <WalkSettingsPanel settings={walkSettings} onChange={setWalkSettings} lang={uiLang === "he" ? "he" : "en"} />
                  </WalkSlot>
                    </>
                  ) : null}
                  <WalkSlot walking order={84}>
                    <div className="space-y-1 text-[13px] leading-[18px] text-charcoal/80">
                      <p>Route: © openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors</p>
                      {companion.attribution ? <p>{companion.attribution}</p> : null}
                    </div>
                  </WalkSlot>
                </>
              )}
              {wm ? (
                <MoreSheet open={walkMoreOpen} onClose={() => setWalkMoreOpen(false)} title={planCopy.more} closeLabel={planCopy.close} dir={uiLang === "he" ? "rtl" : "ltr"}>
                  <MoreGroup title={planCopy.groupSettings}>
                    <DayNightRow lang={planLang} />
                    {voiceSupported ? (
                      <MoreRow icon={<RowIcon d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4" />} label={planCopy.voiceQuestions}>
                        <MoreSeg label={planCopy.voiceQuestions} value={voiceOn ? "on" : "off"} onChange={(id) => { writeTtsOptIn(id === "on"); setVoiceOn(id === "on"); }} items={[{ id: "off", label: planCopy.off }, { id: "on", label: planCopy.on }]} />
                      </MoreRow>
                    ) : null}
                    {walkPhase === "walking" ? (
                      <MoreRow icon={<RowIcon d="M4 18c3-8 6 2 9-6s5-2 7-8" />} label={planCopy.walkedPath}>
                        <MoreSeg label={planCopy.walkedPath} value={showWalkedPath ? "show" : "hide"} onChange={(id) => setShowWalkedPath(id === "show")} items={[{ id: "hide", label: planCopy.hide }, { id: "show", label: planCopy.show }]} />
                      </MoreRow>
                    ) : null}
                    <MoreRow icon={<RowIcon d="M4 7h2.5M11.5 7H20M4 12h8.5M17.5 12H20M4 17h2M11 17h9" />} label={planCopy.walkSettings} chevron={walkMoreSub !== "settings"} expanded={walkMoreSub === "settings"} onClick={() => setWalkMoreSub((v) => (v === "settings" ? null : "settings"))} />
                    {walkMoreSub === "settings" ? (
                      <div className="tk-more-panel">
                        <WalkSettingsPanel settings={walkSettings} onChange={setWalkSettings} lang={planLang} />
                      </div>
                    ) : null}
                  </MoreGroup>
                  <MoreGroup title={planCopy.groupRoute}>
                    <MoreRow icon={<RowIcon d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5 5-2z" />} label={planCopy.routeBriefing} chevron={walkMoreSub !== "brief"} expanded={walkMoreSub === "brief"} onClick={() => setWalkMoreSub((v) => (v === "brief" ? null : "brief"))} />
                    {walkMoreSub === "brief" ? (
                      <div className="tk-more-panel">
                        <TrailIntelligencePanel report={trailBriefing} isLoading={isTrailBriefingLoading} error={trailBriefingError} />
                      </div>
                    ) : null}
                    {isRecording || recordedPointCount > 0 ? (
                      <>
                        <MoreRow icon={<RowIcon d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />} label={planCopy.recording} value={planCopy.points(recordedPointCount)} chevron={walkMoreSub !== "rec"} expanded={walkMoreSub === "rec"} onClick={() => setWalkMoreSub((v) => (v === "rec" ? null : "rec"))} />
                        {walkMoreSub === "rec" ? (
                          <div className="tk-more-panel">
                            <WalkRecordingPanel
                              isRecording={isRecording}
                              pointCount={recordedPointCount}
                              onDownload={() => {
                                const points = walkRecorderRef.current?.getPoints() ?? [];
                                if (points.length > 0) downloadGpx(points, uiLang === "he" ? "ההליכה-שלי" : "My Walk", walkPlan?.orderedAttractions ?? []);
                              }}
                              onDownloadCsv={() => {
                                const points = walkRecorderRef.current?.getPoints() ?? [];
                                if (points.length > 0) downloadCsv(points, walkPlan?.orderedAttractions ?? [], uiLang === "he" ? "ההליכה-שלי" : "My Walk");
                              }}
                            />
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </MoreGroup>
                  {walkPhase === "walking" && isSimulating ? (
                    <MoreGroup title={planCopy.simulateWalk}>
                      <MoreRow icon={<RowIcon d="M9.5 3.5h5M10.5 3.5v5.5L5 19a1.3 1.3 0 0 0 1.2 2h11.6A1.3 1.3 0 0 0 19 19l-5.5-10V3.5M7.8 15h8.4" />} label={isStrayLoading ? planCopy.differentLoading : isSimulatedStray ? planCopy.simRejoin : planCopy.simDeviate} disabled={isStrayLoading} onClick={toggleStray} testId="sim-stray" />
                      {strayNotice ? <p role="status" className="tk-note">{strayNotice}</p> : null}
                      <MoreRow icon={<RowIcon d="M4 18l5-5 4 3 7-9" />} label={planCopy.simPace}>
                        <MoreSeg label={planCopy.simPace} value={simulatedPaceDrift ?? "normal"} onChange={(id) => setPaceDrift(id === "slow" || id === "fast" ? id : null)} items={[{ id: "slow", label: planCopy.paceSlow }, { id: "normal", label: planCopy.paceNormal }, { id: "fast", label: planCopy.paceFast }]} />
                      </MoreRow>
                    </MoreGroup>
                  ) : null}
                  <MoreGroup title={planCopy.groupRoute}>
                    <MoreRow icon={<R58Icon name="end" />} label={uiLang === "he" ? "סיום הליכה" : "End walk"} onClick={() => { setWalkMoreOpen(false); setEndAsk(true); }} testId="more-end-walk" />
                  </MoreGroup>
                </MoreSheet>
              ) : null}
              {wm && isDetailsOpen ? (
                <div style={{ order: 100 }} className="tk-dock is-walk sticky -bottom-[14px] z-20 -mx-[14px] -mb-[14px] mt-2">
                  <button
                    type="button"
                    data-testid="details-ask"
                    onClick={() => {
                      // What the walk sheet's Ask does: the walk chat opens over the map.
                      setIsDetailsOpen(false);
                      walkChat.open();
                    }}
                    className="tk-btn tk-btn-primary"
                  >
                    <ChatIcon className="h-5 w-5" />
                    {planCopy.askShort}
                  </button>
                  <button
                    type="button"
                    data-testid="details-end-walk"
                    onClick={() => setEndAsk(true)}
                    className="tk-btn tk-btn-secondary !min-h-[52px]"
                  >
                    <StopIcon />
                    {detailsEndConfirm ? walkCopy.hud.sheet[planLang].endConfirm : walkCopy.hud.sheet[planLang].endWalk}
                  </button>
                </div>
              ) : null}
              {walkTrackingMessage ? (
                <WalkSlot walking={walkMode} order={82}>
                  <Card>
                    <p className="text-[13px] text-amber-700">{walkTrackingMessage}</p>
                  </Card>
                </WalkSlot>
              ) : null}
              {isSignedIn && (
                // Stays mounted while walking so the conversation continues; collapsed then, so it never pushes End Walk down.
                <WalkSlot walking={walkMode} order={15}>
                <details className={walkMode ? "rounded-tk-card bg-tk-card shadow-tk-card" : "contents [&>summary]:hidden"} open={!walkMode || chatOpen}
                  onToggle={(e) => { if (walkMode) setChatOpen(e.currentTarget.open); }}>
                <summary className="cursor-pointer px-4 py-2.5 font-brand text-sm font-semibold text-tk-ink">{uiLang === "he" ? "צ׳אט עם Traike — תכנון מחדש" : "Chat with Traike — re-plan"}</summary>
                <ScreenBoundary name="assistant-chat" {...guard}><AssistantChat
                  startTick={startTick}
                  chatsTick={chatsTick}
                  onFullPlanner={() => setIsAdvancedOpen(true)}
                  onChooseOnMap={() => setMapFull(true)}
                  presetTheme={themePreset}
                  moreRoute={(close) => (
                    <>
                      <SavedPlacePicker variant="row" addedIds={wishlist.map((w) => w.id)} inWalkIds={(walkPlan?.orderedAttractions ?? []).map((a) => a.id)} onAdd={addSavedPlacesToWalk} lang={uiLang === "he" ? "he" : "en"} />
                      {walkPlan || trailBriefing || isTrailBriefingLoading || trailBriefingError ? (
                        <>
                          <MoreRow icon={<RowIcon d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5 5-2z" />} label={PLAN_COPY[uiLang === "he" ? "he" : "en"].routeBriefing} chevron={!moreBriefOpen} expanded={moreBriefOpen} onClick={() => setMoreBriefOpen((v) => !v)} />
                          {moreBriefOpen ? (
                            <div className="tk-more-panel">
                              <TrailIntelligencePanel report={trailBriefing} isLoading={isTrailBriefingLoading} error={trailBriefingError} />
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      {walkPlan || previewPlaces.length > 0 || promptAttractions ? (
                        <MoreRow icon={<RowIcon d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />} label={PLAN_COPY[uiLang === "he" ? "he" : "en"].startOver} onClick={() => { close(); handleClearAll(); }} />
                      ) : null}
                    </>
                  )}
                  moreSettings={() => (
                    <>
                      {googleMap ? <BaseMapRow lang={uiLang === "he" ? "he" : "en"} mapType={mapType} onMapType={setMapType} /> : null}
                      <DayNightRow lang={uiLang === "he" ? "he" : "en"} />
                    </>
                  )}
                  moreSettingsTail={() =>
                    walkPlan || isSimulating ? (
                      <MoreRow icon={<RowIcon d="M9.5 3.5h5M10.5 3.5v5.5L5 19a1.3 1.3 0 0 0 1.2 2h11.6A1.3 1.3 0 0 0 19 19l-5.5-10V3.5M7.8 15h8.4" />} label={PLAN_COPY[uiLang === "he" ? "he" : "en"].simulateWalk} testId="simulate-row">
                        <MoreSeg label={PLAN_COPY[uiLang === "he" ? "he" : "en"].simulateWalk} value={isSimulating ? "on" : "off"} onChange={(id) => setIsSimulating(id === "on")} items={[{ id: "off", label: PLAN_COPY[uiLang === "he" ? "he" : "en"].off }, { id: "on", label: PLAN_COPY[uiLang === "he" ? "he" : "en"].on }]} />
                      </MoreRow>
                    ) : null
                  }
                  morePrefs={
                    <>
                      <WalkSettingsPanel settings={walkSettings} onChange={setWalkSettings} lang={uiLang === "he" ? "he" : "en"} />
                      <StandingFactsPanel isSignedIn={isSignedIn} learnPreferences={walkSettings.preferenceLearningEnabled} lang={uiLang === "he" ? "he" : "en"} />
                    </>
                  }
                  originIsHere={originIsHere}
                  fullScreen={chatFull}
                  onFullScreenChange={setChatFull}
                  onEmptyChange={setChatEmpty}
                  lang={uiLang === "he" ? "he" : "en"}
                  prefill={chatPrefill}
                  resetTick={chatResetTick}
                  onEnableLearning={() => setWalkSettings({ learningConsent: "granted", preferenceLearningEnabled: true })}
                  onClear={handleClearAll}
                  origin={currentPosition ?? mapClickedCoords ?? null}
                  isBuilding={isWalkPlanLoading}
                  onPlacesChange={setPreviewPlaces}
                  queuedPlaces={
                    walkMode
                      ? // Mid-walk Sol must see the walk it is changing: the stops still ahead, then any queued saved place.
                        [
                          ...(walkPlan?.orderedAttractions ?? []).filter((a) => !visitedAttractionIds.includes(a.id)),
                          ...wishlist.filter((w) => !(walkPlan?.orderedAttractions ?? []).some((a) => a.id === w.id)),
                        ].map((p) => ({ name: p.name, coordinates: p.coordinates }))
                      : wishlist.map((w) => ({ name: w.name, coordinates: w.coordinates }))
                  }
                  walking={walkMode}
                  onFocusPlace={(coordinates) => {
                    // A tapped place is shown on the map, so full screen gets out of the way first.
                    setChatFull(false);
                    focusOn(coordinates, 17);
                  }}
                  walkReady={walkPhase === "planned"}
                  onSetOrigin={(coordinates, source) => {
                    setOriginIsHere(source === "here");
                    setCurrentPosition(coordinates);
                    focusOn(coordinates, 14);
                  }}
                  onFocusArea={(coordinates) => focusOn(coordinates, 12)}
                  onStart={(simulate) => {
                    if (!simulate) void requestCompassPermission(); // inside the tap: iOS only asks for the compass there
                    setIsSimulating(simulate);
                    setStartRequested(true);
                  }}
                  onBuild={(build: AssistantBuild) => {
                    // The chat may have found a queued place under its own id and a different name; hand it
                    // back the saved place's identity so the planner and the picker know it is that place.
                    const savedFor = (s: Attraction) =>
                      wishlistRef.current.find((w) => w.id === s.id || haversineDistance(s.coordinates, w.coordinates) <= 40);
                    const stops = build.stops.map((s) => {
                      const w = savedFor(s);
                      return w ? { ...s, id: w.id } : s; // keep the chat's coordinates: its checked route passes through them
                    });
                    // Mid-walk: rebuild from where the walker is, with the time that is left — not from the chat's first start.
                    const midWalk = walkPhaseRef.current === "walking" ? midWalkRebuildState() : null;
                    if (midWalk) {
                      // What the walker just stated to Sol is part of the walk's constraints too.
                      applyPlanOps([
                        ...(build.timeExplicit ? [{ op: "set_budget" as const, minutes: build.availableMinutes }] : []),
                        ...(build.endExplicit && build.maxEndDistanceFromOriginMeters !== undefined ? [{ op: "set_loop" as const, on: build.maxEndDistanceFromOriginMeters === 0 }] : []),
                        ...(build.excludedCategories ?? []).map((category) => ({ op: "exclude_category" as const, category })),
                      ]);
                      // Sol already holds the walk's stops (the queued saved places it was shown are in `stops` when it kept them):
                      // adding the wishlist on top would bring back a place the walker just asked to drop.
                      const { input, options } = buildOptionRebuildRequest(midWalk, stops, build.timeExplicit ? { minutesFromNow: build.availableMinutes } : undefined);
                      // "I walk 2 km/h": Sol's stated pace re-times the walk. "End back where I started" (0) or "finish within N km" is
                      // applied too (a loop also sends the real start as returnTo, see the build body).
                      const sized: WalkCompanionInput = {
                        ...input,
                        // A loop the walker asked for (here or in the walk chat) stays a loop.
                        ...(planStateRef.current?.hard.loop ? { maxEndDistanceFromOriginMeters: 0 } : {}),
                        ...(build.paceExplicit ? { walkingPaceMinPerKm: build.walkingPaceMinPerKm } : {}),
                        ...(build.endExplicit && build.maxEndDistanceFromOriginMeters !== undefined ? { maxEndDistanceFromOriginMeters: build.maxEndDistanceFromOriginMeters } : {}),
                      };
                      return handleBuildWalk(
                        // Sol's stops are pinned so the optimizer cannot drop them.
                        sized,
                        {
                          ...options,
                          pinnedIds: Array.from(new Set([...(options.pinnedIds ?? []), ...stops.map((s) => s.id)])),
                          fixedOrder: build.fixedOrder,
                          aiDecided: true,
                          routeRules: build.routeRules,
                          validate: (p) => planRefusal(p),
                        },
                      ).then((p) => p !== null);
                    }
                    setOriginIsHere(false);
                    setCurrentPosition(build.origin);
                    focusOn(build.origin, 14);
                    // A time the walker stated before the walk is its budget once it starts.
                    if (build.timeExplicit) statedBudgetRef.current = build.availableMinutes;
                    statedExcludedRef.current = build.excludedCategories ?? [];
                    appLoopRef.current = build.appLoop === true;
                    return handleBuildWalk(
                      {
                        origin: build.origin,
                        availableMinutes: build.availableMinutes,
                        walkingPaceMinPerKm: build.walkingPaceMinPerKm,
                        radiusMeters: build.radiusMeters,
                        maxEndDistanceFromOriginMeters: build.maxEndDistanceFromOriginMeters,
                      },
                      // Only the stops Sol checked: the queued saved places were shown to it every turn, so one it left out
                      // did not fit (or was refused); adding it back here would build a walk nobody checked.
                      { keepAttractions: stops, pinnedIds: stops.map((s) => s.id), chatPins: true, fixedOrder: build.fixedOrder, presetGeometry: build.geometry, presetAccess: build.routeRules?.access, aiDecided: true, fillRemainingTime: false, routeRules: build.routeRules, autoResume: walkPhaseRef.current === "walking" },
                    ).then((p) => p !== null);
                  }}
                  getCurrentWalk={() => {
                    const toStop = (a: Attraction) => {
                      const placeId = googlePlaceId(a);
                      return { name: a.name, coordinates: a.coordinates, category: a.category, ...(placeId ? { placeId } : {}) };
                    };
                    const saved = walkPreview?.walk;
                    if (saved) {
                      return { source: "saved", start: saved.start, stops: saved.stops.map((st) => ({ name: st.name, coordinates: { lat: st.lat, lng: st.lng }, category: st.category, ...(st.placeId ? { placeId: st.placeId } : {}) })), totalMin: saved.totalMin ?? undefined };
                    }
                    const plan = walkPlanRef.current;
                    const input = walkInputRef.current;
                    if (!plan || !input) return null;
                    if (walkPhaseRef.current === "walking") {
                      const elapsed = legElapsedMin();
                      return {
                        source: "walking",
                        // Where the walk began: after a rebuild `input.origin` is only where it was rebuilt.
                        start: walkStartPointRef.current ?? input.endAnchor ?? input.origin,
                        stops: plan.orderedAttractions.filter((a) => !visitedAttractionIds.includes(a.id)).map(toStop),
                        totalMin: Math.round(plan.totalMinutes),
                        remainingMin: Math.max(0, Math.round(Math.min(input.availableMinutes, plan.totalMinutes) - elapsed)),
                        pace: {
                          plannedMinPerKm: input.walkingPaceMinPerKm,
                          ...(sustainedKmh() != null ? { measuredKmh: sustainedKmh() as number } : {}),
                          ...(walkStats?.timeToFinishMin != null && input.availableMinutes < 480 ? { spareMin: input.availableMinutes - (walkStats.elapsedMin + walkStats.timeToFinishMin) } : {}),
                        },
                        // What the walker asked of this walk: Sol keeps its changes inside it.
                        ...(planStateRef.current
                          ? (() => {
                              const ps = planStateRef.current;
                              const left = remainingBudgetMin(ps, Date.now());
                              return { constraints: { ...(left !== undefined ? { budgetLeftMin: Math.round(left) } : {}), ...(ps.hard.loop ? { loop: true } : {}), excludedCategories: ps.hard.excludedCategories } };
                            })()
                          : {}),
                      };
                    }
                    return { source: "plan", start: input.origin, stops: plan.orderedAttractions.map(toStop), totalMin: Math.round(plan.totalMinutes) };
                  }}
                /></ScreenBoundary>
                </details>
                </WalkSlot>
              )}
              </div>
            </>
          ) : (
            <HikeSearchPanel
              isSearching={isSearching}
              originLatValue={hikeSearchOriginInput.lat}
              originLngValue={hikeSearchOriginInput.lng}
              onOriginInputChange={setHikeSearchOriginInput}
              useMapClickForOrigin={useMapClickForHikeOrigin}
              onUseMapClickForOriginChange={setUseMapClickForHikeOrigin}
              onFindHike={({
                origin,
                endpoint,
                maxDistanceKm,
                maxStartDistanceKm,
                maxFinishDistanceFromOriginKm,
                desiredRouteCount,
              }) => {
                void (async () => {
                  cancelSearch();
                  hikeSearchTokenRef.current += 1;
                  const searchToken = hikeSearchTokenRef.current;
                  const searchConstraints =
                    maxDistanceKm && maxDistanceKm > 0
                      ? {
                          ...constraints,
                          maxDistance: {
                            enabled: true,
                            maxKm: maxDistanceKm,
                          },
                        }
                      : constraints;

                  const result = await findHike(
                    {
                      origin,
                      endpoint,
                      preferences: {
                        maxDistanceMeters:
                          maxDistanceKm && maxDistanceKm > 0
                            ? maxDistanceKm * 1000
                            : undefined,
                        maxStartDistanceMeters:
                          maxStartDistanceKm && maxStartDistanceKm > 0
                            ? maxStartDistanceKm * 1000
                            : undefined,
                        maxFinishDistanceFromOriginMeters:
                          maxFinishDistanceFromOriginKm &&
                          maxFinishDistanceFromOriginKm > 0
                            ? maxFinishDistanceFromOriginKm * 1000
                            : undefined,
                        desiredRouteCount:
                          desiredRouteCount && desiredRouteCount > 0
                            ? desiredRouteCount
                            : 1,
                      },
                    },
                    searchConstraints,
                  );

                  // Abort if the state was cleared or the mode switched mid-flight
                  if (searchToken !== hikeSearchTokenRef.current || !result) {
                    return;
                  }

                  applyRoute(result.route);
                  setWaypoints(result.route.orderedWaypoints);
                  const firstPoint = result.route.geometry[0];
                  if (firstPoint) {
                    focusOn(firstPoint, 13);
                  }
                })();
              }}
            />
          )}

          {isAdvancedOpen ? (
            <Card className="grid grid-cols-2 gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  hikeSearchTokenRef.current += 1;
                  clearRoute();
                }}
              >
                Clear Route
              </Button>
              <Button variant="danger" onClick={handleClearAll}>
                Clear All
              </Button>
            </Card>
          ) : (
            <>
              {/* Only when there is something to clear. */}
              {!walkMode && !walksScreen && !isSignedIn && (walkPlan || previewPlaces.length > 0 || promptAttractions) ? (
                <button type="button" onClick={handleClearAll} className="mx-auto flex min-h-11 items-center gap-[8px] text-[14px] font-semibold text-tk-body">
                  <RefreshIcon className="h-[15px] w-[15px]" />
                  {PLAN_COPY[uiLang === "he" ? "he" : "en"].startOver}
                </button>
              ) : null}
              {!walkMode && !hubTab && !isSignedIn ? (
                <div className="-mx-4 border-t border-tk-hair">
                  <button
                    type="button"
                    onClick={() => setIsAdvancedOpen(true)}
                    title="Open the full planner: your own stops, route rules and hike search"
                    className="tk-bar w-full cursor-pointer !border-0"
                  >
                    <span>{PLAN_COPY[uiLang === "he" ? "he" : "en"].advanced}</span>
                    <ExpandIcon className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </>
          )}

          {isAdvancedOpen ? (
            <>
              <RouteResults route={route} error={hikeSearchError ?? error} />
              {plannerMode !== "walk-companion" ? (
                <TrailIntelligencePanel
                  report={trailBriefing}
                  isLoading={isTrailBriefingLoading}
                  error={trailBriefingError}
                />
              ) : null}
            </>
          ) : null}
        </div>
        {!walkMode && !hubTab && (isAdvancedOpen && plannerMode !== "walk-companion") && mapOptionsCard}
        </div>
      </aside>

      {walksDuringWalk && (
        <div data-testid="walks-during-walk" className="order-1 min-h-0 w-full flex-1 overflow-y-auto overscroll-contain bg-cream">
          <WalksBand lang={uiLang === "he" ? "he" : "en"} summary={walksSummary} />
          <div className="sticky top-0 z-20 flex justify-center bg-cream/90 px-4 py-2 backdrop-blur">
            <button type="button" onClick={() => onNavigate?.("walk")} className={`${BTN} w-full max-w-[440px]`}>
              {uiLang === "he" ? "חזרה להליכה" : "Back to your walk"}
            </button>
          </div>
          <div className="tk-page r34-end space-y-[15px] px-4 pb-6">
            {isSignedIn ? (
              <>
                <WalksTabs
                  lang={uiLang === "he" ? "he" : "en"}
                  value={walksSegment === "history" ? "walked" : "saved"}
                  summary={walksSummary}
                  onChange={(id) => {
                    if (id === "friends") onNavigate?.("social");
                    else chooseWalksTab(id === "walked" ? "history" : "saved");
                  }}
                />
                <ScreenBoundary name="my-walks" {...guard}><MyWalksPanel
                  segment={walksSegment}
                  lang={uiLang === "he" ? "he" : "en"}
                  onNewRoute={() => onNavigate?.("walk")}
                  isSignedIn={isSignedIn}
                  refreshKey={walksVersion}
                  previewId={null}
                  onWalkAgain={(walk) => confirmEndWalkThen(() => walkAgainFromSaved(walk))}
                  onEditAsNew={(walk) =>
                    confirmEndWalkThen(() => {
                      const { input, attractions, routeRules } = rebuildFromSaved(walk);
                      setSideTab("plan");
                      onNavigate?.("plan");
                      void handleBuildWalk(input, { keepAttractions: attractions, fixedOrder: true, routeRules: routeRules as AssistantBuild["routeRules"] });
                    })
                  }
                /></ScreenBoundary>
              </>
            ) : null}
          </div>
        </div>
      )}

      <Sheet open={endAsk} onClose={() => setEndAsk(false)} title={uiLang === "he" ? "לסיים את ההליכה?" : "End this walk?"} closeLabel={uiLang === "he" ? "סגירה" : "Close"} dir={uiLang === "he" ? "rtl" : "ltr"} testId="end-walk-sheet">
        <button type="button" className="r58-primary" data-testid="end-walk-confirm" onClick={() => { setEndAsk(false); handleEndWalk(); }}>{uiLang === "he" ? "סיום הליכה" : "End walk"}</button>
        <button type="button" className="r58-plain r58-keepwalking" onClick={() => setEndAsk(false)}>{uiLang === "he" ? "ממשיכים ללכת" : "Keep walking"}</button>
      </Sheet>
      {againFlow && (
        <WalkAgainSheet
          walk={againFlow.walk}
          here={againFlow.here}
          decision={againFlow.decision}
          lang={uiLang === "he" ? "he" : "en"}
          supported={WALK_AGAIN_SUPPORTED}
          onChoose={(option) => runWalkAgain(againFlow.walk, option, againFlow.here)}
          onClose={() => setAgainFlow(null)}
        />
      )}

      {/* Percentage height, not viewport height: when stacked, the map takes a
          share of the frame it is in — a 45vh map inside a 560px frame would
          leave the sidebar nothing. */}
      {/* The wrapper is the flex item the map section used to be. Our routing credit sits in flow right under the map
          (Plan) or at the bottom of the walk sheet (Live Walk), never on the map's edge. */}
      <div
        className={`tk-plan-map ${walkMode || mapFull ? "tk-walk-map " : ""}${chatPlan ? "tk-plan-small " : ""}${mapFull && !walkMode && isSignedIn ? "tk-plan-full " : ""}${readyPlan ? "has-plan " : ""}flex-col ${walkMode ? "@4xl:order-2 @4xl:h-full @4xl:min-h-0 @4xl:flex-1" : "@3xl:order-2 @3xl:h-full @3xl:min-h-0 @3xl:flex-1"} ${
          walkMode || mapFull
            ? "order-1 h-full min-h-0 flex-1"
            : "order-1 h-[40%] min-h-[200px] shrink-0 border-b-[1.5px] border-[var(--tk-ctl)] @3xl:border-b-0"
        } ${hubTab ? "hidden" : "flex"}`}
      >
      <section className="relative min-h-0 flex-1 overflow-hidden">
        {walkMode && isOffRoute && routeOrderAsk ? (
          <div
            role="dialog"
            aria-label={walkCopy.routeOrder[uiLang === "he" ? "he" : "en"].title}
            data-testid="route-order-ask"
            className="absolute inset-x-3 top-3 z-[800] mx-auto flex max-w-[420px] flex-col gap-2 rounded-[28px] bg-paper p-4 shadow-tk-card"
          >
            <h2 dir="auto" className="font-display text-[20px] leading-6 text-forest">{walkCopy.routeOrder[uiLang === "he" ? "he" : "en"].title}</h2>
            {(["keep", "reorder"] as const).map((order) => (
              <button
                key={order}
                type="button"
                onClick={() => {
                  setRouteOrderAsk(false);
                  runDeviationTriggeredRebuild(order);
                }}
                className={order === "keep" ? BTN : BTN_ALT}
              >
                {walkCopy.routeOrder[uiLang === "he" ? "he" : "en"][order]}
              </button>
            ))}
            <button type="button" onClick={() => setRouteOrderAsk(false)} className="min-h-11 rounded-full px-4 text-[15px] font-medium text-charcoal/70">
              {walkCopy.routeOrder[uiLang === "he" ? "he" : "en"].cancel}
            </button>
          </div>
        ) : null}
        {walkMode && isOffRoute && offRouteCard === null && optionsOffer === null && !isWalkPlanLoading ? (
          <button
            type="button"
            onClick={() => {
              // Reopen the card with all three answers; it rebuilds only if they choose to.
              dismissalRef.current.clear();
              offRouteDismissedRef.current = false;
              setOffRouteDismissed(false);
              setWalkNotice(null);
            }}
            className="absolute left-1/2 top-[calc(max(12px,env(safe-area-inset-top))+100px)] z-[590] flex h-11 -translate-x-1/2 items-center rounded-full border border-forest/20 bg-paper px-4 text-sm font-semibold text-forest shadow-tk-card"
          >
            {walkCopy.offRouteCard[uiLang === "he" ? "he" : "en"].pill(offRouteMeters)}
          </button>
        ) : null}
        {!walkMode ? (
          <button
            type="button"
            onClick={() => setMapFull((v) => !v)}
            aria-pressed={mapFull}
            aria-label={PLAN_COPY[uiLang === "he" ? "he" : "en"][mapFull ? "backToPlan" : "fullMap"]}
            className="tk-rnd absolute right-3 top-3 z-[700] @3xl:!hidden"
          >
            {mapFull ? <CollapseIcon className="h-5 w-5" /> : <ExpandIcon className="h-5 w-5" />}
          </button>
        ) : null}
        {!walkMode ? (
          <button
            type="button"
            onClick={() => void showMeOnMap()}
            aria-label={planCopy.showMe}
            aria-busy={finding}
            data-testid="plan-locate"
            className="tk-rnd tk-rnd-me absolute right-3 top-16 z-[700]"
          >
            <R58Icon name="locate" />
          </button>
        ) : null}
        {!walkMode && findFailed ? <p role="status" className="r58-mapnote">{planCopy.showMeFailed}</p> : null}
        {!walkMode && !hubTab && googleMap ? (
          <PlacesLayerToggles
            rated={topRated && !ratedQuiet}
            all={googleAll && !ratedQuiet}
            onRated={setRatedLayer}
            onAll={setGoogleAllLayer}
            lang={uiLang === "he" ? "he" : "en"}
            searchSlot={setRatedSearchSlot}
            className={`tk-plan-chips inset-x-3 top-3 justify-end ${readyPlan && !mapFull ? "is-off" : ""}`}
          >
            <button
              type="button"
              onClick={() => setExploreOpen("plan")}
              aria-label={uiLang === "he" ? "מה יש סביבי, מהמפה" : "What's around, from the map"}
              className="pointer-events-auto tk-champagne tk-mappill tk-near"
            >
              <span aria-hidden className="tk-champagne-ring" />
              {uiLang === "he" ? "מה יש סביבי" : "What's around"}
            </button>
            {topRatedNote ? <span role="status" className="rounded-full bg-paper px-3 py-1 text-[13px] text-forest shadow-tk-card">{topRatedNote}</span> : null}
          </PlacesLayerToggles>
        ) : null}
        {walkMode && googleMap ? (
          // Under the walk HUD's layer, so a raised sheet and the full-screen chat cover them. Only on the full map, at its foot (the design's full map); the small walk map has none.
          <PlacesLayerToggles
            rated={topRated}
            all={googleAll}
            onRated={setRatedLayer}
            onAll={setGoogleAllLayer}
            lang={uiLang === "he" ? "he" : "en"}
            searchSlot={setRatedSearchSlot}
            className={`!z-[590] r58-walkpills ${walkMapFull ? "" : "is-off"}`}
          >
            {topRatedNote ? <span role="status" className="rounded-full bg-paper px-3 py-1 text-[13px] text-forest shadow-tk-card">{topRatedNote}</span> : null}
          </PlacesLayerToggles>
        ) : null}
        <ScreenBoundary name="map" {...guard}><DynamicMap
          waypoints={walkPreview?.waypoints ?? waypoints}
          routeGeometry={
            walkPreview ? [] : walkPhase === "walking" ? remainingGeometry : (route?.geometry ?? [])
          }
          fitPath={walkPreview?.path ?? planFit}
          center={center}
          focusTick={focusTick}
          zoom={zoom}
          onMapClick={handleMapClick}
          walkedGeometry={walkPhase === "walking" && showWalkedPath ? walkedDrawn : undefined}
          currentPosition={currentPosition ?? undefined}
          currentAccuracyM={walkMode ? currentAccuracyM ?? undefined : undefined}
          headingStore={walkMode ? walkerHeading.store : undefined}
          lang={uiLang === "he" ? "he" : "en"}
          followPosition={walkPhase === "walking"}
          previewPlaces={plannerMode === "walk-companion" ? previewPlaces : []}
          onAddToWalk={walkPhase === "walking" ? undefined : addMapPlaceToWalk}
          addedIds={wishlist.map((w) => w.id)}
          pinnedIds={pinnedAttractionIds}
          // Gated on `walkPlan` existing, not on `walkPhase === "walking"` —
          // fixed 2026-08-24, found as a discoverability gap in the map-pin
          // work above. `handleBuildWalk` sends `pinnedAttractionIds` on
          // every build, including the very first one, so a pin set while
          // looking at the "planned" screen (before pressing Start Walk)
          // already does something real: it survives straight into
          // `Start Walk` and is honoured by the first automatic mid-walk
          // rebuild that follows. It does NOT survive a walker-initiated
          // `Build My Walk` retry — that path takes the `!options?.autoResume`
          // branch, which clears pins before the request body is even built,
          // and neither "+ 15 min and retry" nor the prompt-walk options pass
          // pins through. Restricting the tap to `walking` only hid a control
          // that already worked on this one path. Still off before a plan
          // exists at all, because until then the markers on screen may be
          // hand-drawn waypoints whose ids no pin means anything against.
          onTogglePin={walkPlan && !walkPreview ? toggleAttractionPin : undefined}
          onRemoveStop={walkPlan && !walkPreview ? removeStopFromMap : undefined}
          focusStop={walkPlan && !walkPreview && !walkMode ? stopFocus : null}
          onStopPopupClose={(id) => setPickedStopId((cur) => (cur === id ? null : cur))}
          visitedIds={visitedAttractionIds}
          hudInset={walkMode}
          mapType={mapType}
          nextStopId={walkMode ? (stopsAhead(waypoints, visitedAttractionIds)[0]?.id ?? null) : undefined}
          topRated={(topRated || googleAll) && !ratedQuiet}
          googleAll={googleAll && !ratedQuiet}
          // Mid-walk a place is a change to the walk: one card in the chat, approved or not there.
          onAddPlace={walkPhase === "walking" ? (place) => walkChat.propose({ name: place.name, coordinates: place.coordinates, category: place.category }) : addMapPlaceToWalk}
          onAddRated={walkPhase === "walking" ? (place, placeId) => walkChat.propose({ name: place.name, coordinates: place.coordinates, category: place.category, ...(placeId ? { placeId } : {}) }) : addMapPlaceToWalk}
          ratedSearchSlot={ratedSearchSlot}
          mapFull={walkMapFull}
          onMapFull={walkMode ? toggleWalkMapFull : undefined}
          onTopRatedNote={setTopRatedNote}
          topRatedTap={ratedTap}
          mapCovered={Boolean(exploreOpen)}
          onOpenDetails={walkMode ? openDetailsAtDisplay : undefined}
          extraAttribution={walkMode && companion.attribution ? [companion.attribution] : undefined}
          callouts={walkMode ? callouts : undefined}
          onCalloutSelect={walkMode ? setSelectedCallout : undefined}
          previewRoutes={walkPreview
            ? [{ id: `walk-${walkPreview.id}`, geometry: walkPreview.geometry, highlighted: true }]
            : cardLine
            ? [{ id: `card-${cardLine.key}`, geometry: cardLine.geometry, highlighted: true }]
            : optionsOffer?.options.map((o, i) => ({
                id: `${o.theme}-${i}`,
                geometry: o.geometry,
                highlighted: i === collapseFlow.highlight,
              }))}
        /></ScreenBoundary>
        {exploreOpen ? (
          <ExploreScreen
            lang={uiLang === "he" ? "he" : "en"}
            center={currentPosition ?? mapClickedCoords ?? center}
            route={exploreOpen === "walk" ? remainingGeometry : undefined}
            walker={latestPaceUpdateRef.current ? (currentPosition ?? undefined) : undefined}
            addedIds={wishlist.map((w) => w.id)}
            onClose={() => setExploreOpen(false)}
            onAddToWalk={(place) => {
              if (exploreOpen === "walk") {
                // Mid-walk a place is a change to the walk: one card in the chat, approved or not there.
                setExploreOpen(false);
                const placeId = googlePlaceId(place);
                walkChat.propose({ name: place.name, coordinates: place.coordinates, category: place.category, ...(placeId ? { placeId } : {}) });
              } else addMapPlaceToWalk(place);
            }}
          />
        ) : null}
        {walkPreview && (
          <div className="pointer-events-none absolute inset-x-0 bottom-10 z-[800] flex justify-center gap-2 px-4">
            {walkPreview.walk && (
              <button type="button" onClick={() => { const w = walkPreview.walk; setWalkPreview(null); if (w) walkAgainFromSaved(w); }} className={`${BTN_SM} pointer-events-auto`}>
                {uiLang === "he" ? "צא להליכה" : "Walk"}
              </button>
            )}
            <button type="button" onClick={() => setWalkPreview(null)} className="pointer-events-auto flex cursor-pointer items-center gap-1.5 rounded-full bg-tk-ink px-4 py-1.5 text-sm font-medium text-tk-card shadow-lg">
              <bdi>{walkPreview.title}</bdi><span className="r58-pillsep">{uiLang === "he" ? "סגירה" : "Close"}</span>
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
        )}
        {walkMode && (
          <ScreenBoundary name="walk-hud" {...guard}><WalkHud
            access={(() => {
              const rules = routeRulesRef.current as { access?: unknown; accessFrom?: unknown } | undefined;
              const mode = rules?.access;
              return isAccess(mode) ? { mode, fromMemory: rules?.accessFrom === "memory", onRemove: (forget: boolean) => turnAccessOff(mode, forget) } : null;
            })()}
            mapFull={walkMapFull}
            onMapFull={setWalkMapFull}
            onExplore={googleMap ? () => setExploreOpen("walk") : undefined}
            alert={offRouteCard ? null : walkAlert}
            center={offRouteCard}
            sharing={
              presenceSharing && !presenceGhost
                ? {
                    label: uiLang === "he" ? (presenceAudience === "public" ? "משתפים עם כולם" : "משתפים עם חברים") : presenceAudience === "public" ? "Sharing nearby" : "Sharing with friends",
                    hideLabel: uiLang === "he" ? "הסתרה" : "Hide",
                    onHide: () => {
                      setPresenceGhost(true);
                      setPresenceSharing(false);
                      void presenceRef.current?.clear();
                    },
                  }
                : null
            }
            notice={
              walkNotice
                ? {
                    id: walkNotice.id,
                    text: walkNotice.text,
                    tone: walkNotice.tone,
                    action:
                      walkNotice.onUndo
                        ? { label: walkCopy.notice[uiLang === "he" ? "he" : "en"].undo, onClick: walkNotice.onUndo }
                        : walkNotice.undo && undoTargetFor(previousPlan, walkNotice.snapshot)
                        ? {
                            label: walkCopy.notice[uiLang === "he" ? "he" : "en"].undo,
                            onClick: () => {
                              const target = undoTargetFor(previousPlan, walkNotice.snapshot);
                              if (target) revertToSnapshot(target);
                              // Undo takes this add out for good: unpin it and let it be offered again.
                              const placeIds = walkNotice.placeIds ?? [];
                              if (placeIds.length > 0) {
                                const pins = pinnedAttractionIdsRef.current.filter((p) => !placeIds.includes(p));
                                pinnedAttractionIdsRef.current = pins;
                                setPinnedAttractionIds(pins);
                                for (const id of placeIds) discoveryRef.current?.setState(id, "new");
                              }
                              // The stops this change dropped are back on the walk: let discovery offer them again too.
                              for (const id of walkNotice.dropIds ?? []) droppedStopIdsRef.current.delete(id);
                              setWalkNotice(null);
                            },
                          }
                        : undefined,
                  }
                : null
            }
            chat={(c) => <WalkChatBox chat={walkChat} lang={uiLang === "he" ? "he" : "en"} open={c.open} onOpenChange={c.setOpen} fill={c.fill} draft={c.draft} mapLineKey={cardLine?.key} />}
            openTick={walkChat.openTick}
            sheet={directionSheet}
            stats={walkStats}
            nextStop={nextStopInfo}
            stopProgress={waypoints.length > 0 ? { index: Math.min(waypoints.length, waypoints.length - upcomingStops.length + 1), total: waypoints.length } : null}
            half={halfContent}
            gpsState={gpsState}
            lang={uiLang === "he" ? "he" : "en"}
            onDetails={() => setIsDetailsOpen(true)}
            onEndWalk={handleEndWalk}
            onEndAsk={() => setEndAsk(true)}
            onMore={isSignedIn ? () => setWalkMoreOpen(true) : undefined}
            onSkip={upcomingStops[0] ? () => skipAttraction(upcomingStops[0].id) : undefined}
            voice={voiceSupported ? { on: voiceOn, toggle: () => { writeTtsOptIn(!voiceOn); setVoiceOn(!voiceOn); } } : null}
            creditExtras={mapCreditExtras}
          /></ScreenBoundary>
        )}
      </section>
      {!walkMode && (googleMap || routedLine) ? <MapCredits routed={routedLine} extra={mapCreditExtras} className="tk-plan-credit shrink-0 bg-paper px-3 py-1" /> : null}
      </div>
      </div>
      {/* Outside the aside (below the fold on a phone) and outside the map wrapper (hidden there once the walk is gone):
          what a walk's end shows is on screen at once, and scrolls within the screen. */}
      {(finishData || feedbackAttractions) && (
        <div className="fixed inset-x-3 top-3 z-[800] mx-auto max-h-[calc(100dvh-1.5rem)] max-w-[440px] space-y-3 overflow-y-auto overscroll-contain">
          {finishData && (
            <WalkFinishCard data={finishData} lang={uiLang === "he" ? "he" : "en"} onClose={() => {
              handleClearAll();
              setFinishData(null);
            }} />
          )}
          {feedbackAttractions && (
            <WalkFeedbackCard
              attractions={feedbackAttractions}
              visitedIds={feedbackVisitedIds}
              learnPreferences={walkSettings.preferenceLearningEnabled}
              lang={uiLang === "he" ? "he" : "en"}
              onEnableLearning={() => setWalkSettings({ learningConsent: "granted", preferenceLearningEnabled: true })}
              onStopAsking={() => {
                setWalkSettings({ askStopFeedback: false });
                setFeedbackAttractions(null);
              }}
              onDismiss={() => setFeedbackAttractions(null)}
            />
          )}
        </div>
      )}
      </div>
    </div>
  );
}
