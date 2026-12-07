import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import type { Access } from "./access";
import { accessRules } from "./access-rules";
import { ACCEPTABLE_BAD_KM } from "./clean-route";
import { matchesStreet, type ForbiddenWay } from "./forbidden-ways";
import { insideBoundary, outsideKm, type Boundary } from "./loop-search";
import { analyzeRoute } from "./route-quality";
import type { RouteDetail } from "./ors-route";

export type RuleId = "no_repeat" | "stay_in_area" | "avoid_streets" | "avoid_dangerous" | "via_streets" | "loop" | "end_distance" | "time" | "max_walk" | "open_hours" | "stop_time" | "end_by" | "meal" | "stop_order" | "no_steps" | "max_grade" | "surface" | "accessible_stops" | "transit";
/** met = checked and fine; not_met = checked and broken; partial = checked only in part; not_checked = no data to check with. */
export type RuleStatus = "met" | "not_met" | "partial" | "not_checked";

export interface RuleResult {
  rule: RuleId;
  status: RuleStatus;
  /** What was measured (km, minutes) when the rule is about an amount. */
  value?: number;
  limit?: number;
  detail?: string;
  /** partial / not_checked only because data is missing: other stops would not fix it. */
  dataGap?: true;
  /** open_hours not_met: the places that are closed when the walker gets there, for the app's own sentence. */
  stops?: Array<{ name: string; closesAt?: string; closedAt?: string }>;
  /** no_repeat only: the loop was the app's own default, so a repeat is not a broken rule. Reads `met`; `value` is the km walked twice. */
  soft?: true;
}

export interface Verdict {
  /** True only when every rule that applies is `met`. */
  ok: boolean;
  /** True when at least one rule was checked and is `not_met` (an unchecked rule alone never makes a route "broken"). */
  broken: boolean;
  /** True when no route could be built, so nothing was measured. */
  unavailable?: boolean;
  /** With `unavailable`: the router answered that there is no route between these places (this set fails, the router is fine). */
  noRoute?: boolean;
  rules: RuleResult[];
  walkKm: number;
  walkMin: number;
  visitMin: number;
  totalMin: number;
  /** Minutes of walking added by climbing (already inside walkMin); absent when heights are unknown. */
  climbMin?: number;
  /** Rest minutes (inside visitMin). */
  restMin?: number;
  /** Minutes the ride back adds after the walk ends (waiting included). */
  transitMin?: number;
  /** The start the clock rules assumed ("now") when the walker stated none, epoch ms. */
  startAssumedAt?: number;
  /** Clock time of arriving and leaving each stop, when the start time is known. */
  schedule?: Array<{ id: string; arrive: string; leave: string }>;
}

/** The walker's rules, as far as the verdict needs them (a subset of WalkParams). */
export interface VerdictParams {
  timeMinutes?: number;
  maxWalkKm?: number;
  endDistanceKm?: number;
  noRepeat?: boolean;
  /** The loop (and the no-repeat it implies) is the app's default for an open walk, not the walker's rule: it never breaks the walk. */
  appLoop?: boolean;
  avoidStreets?: string[];
  avoidDangerous?: boolean;
  stayInArea?: string;
  viaStreets?: string[];
  acceptRoughKm?: number;
}

/** True while the loop and its no-repeat are the app's own default (the walker asked for neither). */
export const appLoopSoft = (p: Pick<VerdictParams, "appLoop" | "endDistanceKm" | "noRepeat">): boolean => p.appLoop === true && p.endDistanceKm === 0 && p.noRepeat === true;

/** A walk under this share of the asked time is flagged `partial` (informational). */
const MIN_TIME_FILL = 0.7;

/** A via street counts as walked along when at least this much of the route runs on it. */
const VIA_MIN_KM = 0.06;

const km = (path: Coordinates[]): number => path.reduce((a, p, i) => a + (i ? haversineDistance(path[i - 1], p) : 0), 0) / 1000;
const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Time and distance rules, from numbers measured on the real route (or estimated, when no route rule needs routing). `approx`: the numbers are straight-line estimates, so the rule is at best partial. */
export function limitRules(params: VerdictParams, walkKm: number, walkMin: number, visitMin: number, approx = false): RuleResult[] {
  const totalMin = walkMin + visitMin;
  const rules: RuleResult[] = [];
  const estimated = "distances are straight-line estimates, not a real route";
  if (params.timeMinutes) {
    const fits = totalMin <= params.timeMinutes;
    // Far under the asked time is informational (never a refusal): `dataGap` keeps it from counting as unsettled.
    const short = fits && !approx && totalMin < params.timeMinutes * MIN_TIME_FILL;
    rules.push({ rule: "time", status: !fits ? "not_met" : approx || short ? "partial" : "met", value: Math.round(totalMin), limit: params.timeMinutes, ...(fits && approx ? { detail: estimated } : {}), ...(short ? { detail: "well under the asked time", dataGap: true as const } : {}) });
  }
  if (params.maxWalkKm) {
    const fits = walkKm <= params.maxWalkKm;
    const near = walkKm <= params.maxWalkKm * 1.1;
    rules.push({
      rule: "max_walk",
      status: !near ? "not_met" : !fits || approx ? "partial" : "met",
      value: round1(walkKm),
      limit: params.maxWalkKm,
      ...(near && !fits ? { detail: "over the limit, within the 10% tolerance" } : near && approx ? { detail: estimated } : {}),
    });
  }
  return rules;
}

export function makeVerdict(rules: RuleResult[], walkKm: number, walkMin: number, visitMin: number, climbMin?: number): Verdict {
  return {
    ok: rules.every((r) => r.status === "met"),
    broken: rules.some((r) => r.status === "not_met"),
    rules,
    walkKm: round1(walkKm),
    walkMin: Math.round(walkMin),
    visitMin: Math.round(visitMin),
    totalMin: Math.round(walkMin + visitMin),
    ...(climbMin !== undefined ? { climbMin: Math.round(climbMin) } : {}),
  };
}

export interface VerdictInput {
  geometry: Coordinates[];
  /** Street names and road types the router reported for `geometry`. */
  detail?: RouteDetail;
  origin: Coordinates;
  /** Where a loop must end, when that is not where the route begins (mid-walk). */
  loopHome?: Coordinates;
  params: VerdictParams;
  /** Ways from the map-data service; `failed` when it did not answer. */
  forbidden: { ways: ForbiddenWay[]; failed: boolean };
  /** OSM ways for the streets the walk must go along (every spelling); absent when none were asked for. */
  viaWays?: { ways: ForbiddenWay[]; failed: boolean };
  /** Town outline; null when it could not be fetched. */
  boundary: Boundary | null;
  paceMinPerKm: number;
  visitMin: number;
  /** Walking minutes when legs have their own pace; otherwise km x paceMinPerKm. */
  walkMin?: number;
  /** Climbing minutes inside `walkMin`; undefined when heights are unknown. */
  climbMin?: number;
  /** Rules decided outside the route (opening hours, order, clock). */
  extraRules?: RuleResult[];
  /** Stroller / wheelchair: steps, slope and surface are checked on the route. */
  access?: Access;
  maxGradePct?: number;
}

/** Every rule against one real route. Pure: no network. "not_checked" is decided here and nowhere else. */
export function evaluateRoute(input: VerdictInput): Verdict {
  const { geometry, detail, origin, params, forbidden, boundary } = input;
  const loop = params.endDistanceKm === 0;
  const walkKm = km(geometry);
  const walkMin = input.walkMin ?? walkKm * input.paceMinPerKm;
  const quality = analyzeRoute(geometry, [], input.loopHome ? { closeTo: input.loopHome } : {});
  const rules: RuleResult[] = [];
  const hasNames = (detail?.named.length ?? 0) > 0;

  if (loop) {
    rules.push({ rule: "loop", status: quality.closesLoop ? "met" : "not_met", value: round2(quality.endGapM / 1000), detail: "km between the end and the start" });
  } else if (params.endDistanceKm && params.endDistanceKm > 0) {
    const end = geometry[geometry.length - 1];
    const away = end ? haversineDistance(origin, end) / 1000 : 0;
    rules.push({ rule: "end_distance", status: away <= params.endDistanceKm ? "met" : away <= params.endDistanceKm * 1.1 ? "partial" : "not_met", value: round1(away), limit: params.endDistanceKm, ...(away > params.endDistanceKm && away <= params.endDistanceKm * 1.1 ? { detail: "over the limit, within the 10% tolerance" } : {}) });
  }

  if (params.noRepeat) {
    const clean = quality.repeatedKm <= ACCEPTABLE_BAD_KM;
    rules.push({ rule: "no_repeat", status: clean || appLoopSoft(params) ? "met" : "not_met", value: quality.repeatedKm, ...(!clean && appLoopSoft(params) ? { soft: true as const } : {}) });
  }

  if (params.avoidStreets?.length) {
    const wanted = params.avoidStreets;
    const named = forbidden.ways.filter((w) => w.reason === "named");
    const overpassKm = analyzeRoute(geometry, named.map((w) => w.path)).forbiddenKm;
    const stepKm = round1((detail?.named ?? []).filter((s) => wanted.some((w) => matchesStreet(s.name, w))).reduce((a, s) => a + km(s.path), 0));
    const knownByMap = (w: string) => named.some((n) => n.names.some((x) => matchesStreet(x, w)));
    const known = wanted.filter((w) => knownByMap(w) || (detail?.named ?? []).some((s) => matchesStreet(s.name, w)));
    const value = Math.max(overpassKm, stepKm);
    if (forbidden.failed && !hasNames) {
      rules.push({ rule: "avoid_streets", status: "not_checked", detail: "the map-data service did not answer and the router gave no street names" });
    } else if (value > ACCEPTABLE_BAD_KM) {
      rules.push({ rule: "avoid_streets", status: "not_met", value, detail: forbidden.failed ? "read from the router's street names" : undefined });
    } else if (!forbidden.failed && known.length < wanted.length) {
      const missing = wanted.filter((w) => !known.includes(w));
      rules.push({ rule: "avoid_streets", status: "not_checked", detail: `no street called ${missing.join(", ")} was found near the start: check the spelling` });
    } else {
      rules.push({ rule: "avoid_streets", status: forbidden.failed && known.length < wanted.length ? "partial" : "met", value, ...(forbidden.failed ? { detail: "read from the router's street names" } : {}) });
    }
  }

  if (params.avoidDangerous) {
    if (!forbidden.failed) {
      const dangerous = forbidden.ways.filter((w) => w.reason === "dangerous");
      const value = analyzeRoute(geometry, dangerous.map((w) => w.path)).forbiddenKm;
      rules.push({ rule: "avoid_dangerous", status: value > ACCEPTABLE_BAD_KM ? "not_met" : "met", value });
    } else if (detail?.stateRoads) {
      const value = round1(detail.stateRoads.reduce((a, p) => a + km(p), 0));
      rules.push({ rule: "avoid_dangerous", status: value > ACCEPTABLE_BAD_KM ? "not_met" : "partial", value, detail: "only state roads were checked (the map-data service did not answer)" });
    } else {
      rules.push({ rule: "avoid_dangerous", status: "not_checked", detail: "the map-data service did not answer and the router gave no road types" });
    }
  }

  if (params.stayInArea) {
    if (!boundary) {
      rules.push({ rule: "stay_in_area", status: "not_checked", detail: `no outline found for ${params.stayInArea}` });
    } else {
      // A walker who starts outside the town is not penalised for the way in and out.
      const inside = geometry.map((p) => insideBoundary(p, boundary));
      const first = inside.indexOf(true);
      const last = inside.lastIndexOf(true);
      // Judged on the route's own first point (router data): the start may be a Google place, whose coordinates may not be.
      const startOutside = !inside[0];
      if (first === -1) {
        rules.push({ rule: "stay_in_area", status: "not_met", value: round1(walkKm), detail: `the route never enters ${params.stayInArea}` });
      } else {
        const part = startOutside ? geometry.slice(first, last + 1) : geometry;
        const value = outsideKm(part, boundary);
        rules.push({ rule: "stay_in_area", status: value > ACCEPTABLE_BAD_KM ? "not_met" : "met", value, ...(startOutside ? { detail: `the start is outside ${params.stayInArea}; the way in and out is not counted` } : {}) });
      }
    }
  }

  for (const street of params.viaStreets ?? []) {
    // The router may spell the street in another language than the walker did: OSM knows every spelling, so measure on its ways too.
    const mapWays = (input.viaWays?.ways ?? []).filter((w) => w.names.some((n) => matchesStreet(n, street)));
    const byMap = mapWays.length ? analyzeRoute(geometry, mapWays.map((w) => w.path)).forbiddenKm : 0;
    const byName = (detail?.named ?? []).filter((s) => matchesStreet(s.name, street)).reduce((a, s) => a + km(s.path), 0);
    const along = round2(Math.max(byMap, byName));
    if (along >= VIA_MIN_KM) rules.push({ rule: "via_streets", status: "met", value: along, detail: street });
    else if (mapWays.length) rules.push({ rule: "via_streets", status: "not_met", value: along, detail: street });
    else rules.push({ rule: "via_streets", status: "not_checked", detail: `${street}: not confirmed (the street was not found on the map, so a different spelling cannot be ruled out)` });
  }

  const limits = limitRules(params, walkKm, walkMin, input.visitMin);
  // Without heights the time may be short by the climbing: near the limit that is not a clean "met".
  for (const r of limits) {
    if (r.rule === "time" && r.status === "met" && input.climbMin === undefined && r.limit && (r.value ?? 0) >= r.limit * 0.85) {
      r.status = "partial";
      r.detail = "climbing is not included (no height data) and the walk is close to the time limit";
    }
  }
  if (input.access) rules.push(...accessRules(detail, input.access, walkKm, input.maxGradePct, params.acceptRoughKm));
  rules.push(...limits, ...(input.extraRules ?? []));
  return makeVerdict(rules, walkKm, walkMin, input.visitMin, input.climbMin);
}

/** No rule is broken, and every rule is met or only lacks data (other stops would not help). */
export function settled(v: Verdict): boolean {
  return !v.unavailable && v.rules.every((r) => r.status === "met" || (r.dataGap && r.status !== "not_met"));
}

/** What the walker is told when a route could not be built at all: every rule is unchecked, never met. */
export function unavailableVerdict(params: VerdictParams, why: string): Verdict {
  const rules: RuleResult[] = [];
  // The app's own default loop is not something the walker asked to have checked.
  if (params.endDistanceKm === 0 && !appLoopSoft(params)) rules.push({ rule: "loop", status: "not_checked", detail: why });
  if (params.noRepeat && !appLoopSoft(params)) rules.push({ rule: "no_repeat", status: "not_checked", detail: why });
  if (params.avoidStreets?.length) rules.push({ rule: "avoid_streets", status: "not_checked", detail: why });
  if (params.avoidDangerous) rules.push({ rule: "avoid_dangerous", status: "not_checked", detail: why });
  if (params.stayInArea) rules.push({ rule: "stay_in_area", status: "not_checked", detail: why });
  for (const street of params.viaStreets ?? []) rules.push({ rule: "via_streets", status: "not_checked", detail: `${street}: ${why}` });
  if (params.timeMinutes) rules.push({ rule: "time", status: "not_checked", limit: params.timeMinutes, detail: why });
  if (params.maxWalkKm) rules.push({ rule: "max_walk", status: "not_checked", limit: params.maxWalkKm, detail: why });
  return { ok: false, broken: false, unavailable: true, rules, walkKm: 0, walkMin: 0, visitMin: 0, totalMin: 0 };
}

/** Rules that are not met, worst first, for ranking alternatives. */
export function brokenRules(v: Verdict): RuleId[] {
  return v.rules.filter((r) => r.status === "not_met").map((r) => r.rule);
}

/** Kilometres of street-level breakage, to compare two routes that both fail. */
export function brokenKm(v: Verdict): number {
  const amount = (r: RuleResult): number => {
    if (r.rule === "end_distance") return Math.max(0, (r.value ?? 0) - (r.limit ?? 0));
    if (r.rule === "via_streets" || r.rule === "loop") return 0.5;
    return r.value ?? 0;
  };
  // A repeat on the app's own default loop is not broken, but a route that repeats less still wins.
  return v.rules.filter((r) => (r.status === "not_met" || r.soft === true) && !["time", "max_walk", "open_hours", "stop_time", "end_by", "meal", "stop_order", "accessible_stops", "transit"].includes(r.rule)).reduce((a, r) => a + amount(r), 0);
}
