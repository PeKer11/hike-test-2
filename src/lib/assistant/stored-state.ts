import { cleanFocus, cleanFocusTypes } from "./focus";
import { cleanUntrustedText } from "@/lib/llm/sanitize";
import { isAccess } from "@/lib/walk/access";

import type { AttractionCategory } from "@/lib/types";

import { DROP_FOR_RULE, MAX_OFFER_OPTIONS, MAX_OFFER_POINTS, type Offer } from "./offers";
import { expireCandidates, type AssistantState, type Candidate } from "./state";
import { cleanTheme, THEME_KINDS, type ThemeKind } from "./theme";

const KINDS = new Set<string>(["food", "nature", "park", "museum", "landmark", "viewpoint", "religious", "shopping", "entertainment", "other"]);

/** The walker's exclusions, trimmed: known kinds and short place ids only. */
export function cleanExclude(raw: unknown): AssistantState["exclude"] | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const categories = Array.isArray(r.categories) ? [...new Set(r.categories.filter((c): c is AttractionCategory => typeof c === "string" && KINDS.has(c)))].slice(0, 10) : [];
  const placeIds = Array.isArray(r.placeIds) ? [...new Set(r.placeIds.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 200))].slice(0, 40) : [];
  return categories.length || placeIds.length ? { categories, placeIds } : undefined;
}

export function parseOrigin(value: unknown): { lat: number; lng: number } | null {
  if (typeof value !== "object" || value === null) return null;
  const { lat, lng } = value as Record<string, unknown>;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

const MAX_STORED_CANDIDATES = 60;
const MAX_STORED_NAME = 120;
const MAX_STORED_STREETS = 10;
const MAX_STORED_AREA = 80;

// The walker can edit the stored state directly (their own row), so it is trimmed to the same limits the tools use.
const cleanText = (v: unknown, max: number): string => (typeof v === "string" ? cleanUntrustedText(v, max) : "");

const NUMERIC_PARAMS = ["timeMinutes", "radiusKm", "endDistanceKm", "maxWalkKm", "paceMinPerKm"] as const;

const finite = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const DROPPABLE = new Set<string>(Object.values(DROP_FOR_RULE));

/** A stored offer, cut to what a tap may use. The stored verdict is only used to skip routing the same line again. */
export function cleanOffer(raw: unknown): Offer | undefined {
  const r = raw as Partial<Offer> | undefined;
  const origin = parseOrigin(r?.origin);
  if (!origin || !Array.isArray(r?.options)) return undefined;
  const options = r.options.slice(0, MAX_OFFER_OPTIONS).flatMap((o) => {
    const label = cleanText(o?.label, 70);
    if (!label || !Array.isArray(o.stopIds) || !finite(o.walkKm, 1000) || !finite(o.totalMin, 10_000)) return [];
    const stopIds = o.stopIds.filter((x): x is string => typeof x === "string").slice(0, 20);
    const line = Array.isArray(o.geometry) && o.geometry.length > 1 && o.geometry.length <= MAX_OFFER_POINTS ? o.geometry.map(parseOrigin) : undefined;
    const geometry = line && line.every((p) => p !== null) ? line : undefined;
    const verdict = o.verdict && Array.isArray(o.verdict.rules) && finite(o.verdict.walkKm, 1000) ? o.verdict : undefined;
    const set = o.set ?? {};
    const drop = Array.isArray(set.drop) ? set.drop.filter((d) => DROPPABLE.has(d)) : [];
    const clean = {
      ...(finite(set.startAt, 1e14) ? { startAt: set.startAt } : {}),
      ...(set.startNow === true ? { startNow: true } : {}),
      ...(drop.length ? { drop } : {}),
      ...(finite(set.acceptRoughKm, 5) ? { acceptRoughKm: set.acceptRoughKm } : {}),
      ...(set.weatherAnswered === true ? { weatherAnswered: true } : {}),
    };
    return stopIds.length ? [{ label, stopIds, walkKm: o.walkKm, totalMin: o.totalMin, ...(verdict ? { verdict } : {}), ...(geometry ? { geometry } : {}), ...(Object.keys(clean).length ? { set: clean } : {}) }] : [];
  });
  return options.length ? { origin, options } : undefined;
}

const cleanNames = (v: unknown): string[] => (Array.isArray(v) ? v.slice(0, 4).map((n) => cleanText(n, MAX_STORED_AREA)).filter(Boolean) : []);
const cleanArea = (a: NonNullable<Candidate["area"]>): NonNullable<Candidate["area"]> => {
  const country = cleanText(a.country, 40);
  return { locality: cleanNames(a.locality), sub: cleanNames(a.sub), ...(country ? { country } : {}) };
};

export function asState(raw: unknown): AssistantState {
  const s = (raw ?? {}) as Partial<AssistantState>;
  const params = { ...(s.params ?? {}) } as Record<string, unknown>;
  for (const key of ["viaStreets", "avoidStreets"]) {
    if (Array.isArray(params[key])) params[key] = (params[key] as unknown[]).slice(0, MAX_STORED_STREETS).map((v) => cleanText(v, MAX_STORED_NAME)).filter(Boolean);
  }
  if (typeof params.stayInArea === "string") params.stayInArea = cleanText(params.stayInArea, MAX_STORED_AREA);
  if (!isAccess(params.access)) delete params.access;
  const theme = cleanTheme(params.theme);
  if (theme) params.theme = theme;
  else delete params.theme;
  const focus = cleanFocus(params.focus);
  if (focus) params.focus = focus;
  else delete params.focus;
  for (const key of NUMERIC_PARAMS) {
    const v = params[key];
    if (v !== undefined && !(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10_000)) delete params[key];
  }
  for (const key of ["appLoop", "noLoop"]) if (params[key] !== true) delete params[key];
  const grade = params.maxGradePct;
  if (grade !== undefined && !(typeof grade === "number" && Number.isFinite(grade) && grade > 0 && grade <= 30)) delete params.maxGradePct;
  const rough = params.acceptRoughKm;
  if (rough !== undefined && !(typeof rough === "number" && Number.isFinite(rough) && rough >= 0 && rough <= 5)) delete params.acceptRoughKm;
  const offer = cleanOffer(s.offer);
  const valid = (Array.isArray(s.candidates) ? expireCandidates(s.candidates, Date.now()) : [])
    .filter((c): c is Candidate => typeof c?.id === "string" && typeof c.placeId === "string" && parseOrigin(c.coordinates) !== null);
  // The newest places, plus every older one something still points at: an offer or the walk must find its stops.
  const named = new Set<unknown>([
    ...(Array.isArray(s.chosen) ? s.chosen : []),
    ...(offer?.options.flatMap((o) => o.stopIds) ?? []),
    ...Object.keys((s.params?.stops as object | undefined) ?? {}),
    ...[s.params?.order?.first, s.params?.order?.last, s.params?.order?.endAt, ...(s.params?.order?.before?.flat() ?? [])],
  ]);
  const newest = valid.length - MAX_STORED_CANDIDATES;
  const candidates = valid.filter((c, i) => i >= newest || named.has(c.id));
  return {
    origin: parseOrigin(s.origin),
    params: params as AssistantState["params"],
    candidates: candidates.map(({ themeKind, area, focus: tags, lodging, addressLike, googleType, asked, ...c }) => ({ ...c, ...(lodging === true ? { lodging } : {}), ...(addressLike === true ? { addressLike } : {}), ...(typeof googleType === "string" && /^[a-z_]{1,40}$/.test(googleType) ? { googleType } : {}), ...(asked === true ? { asked } : {}), ...(cleanFocusTypes(tags).length ? { focus: cleanFocusTypes(tags) } : {}), ...(area ? { area: cleanArea(area) } : {}), ...(THEME_KINDS.includes(themeKind as ThemeKind) ? { themeKind } : {}), name: cleanText(c.name, MAX_STORED_NAME) })),
    chosen: Array.isArray(s.chosen) ? s.chosen.filter((x): x is string => typeof x === "string").slice(0, MAX_STORED_CANDIDATES) : [],
    limitsSettled: s.limitsSettled === true,
    ...(offer ? { offer } : {}),
    ...(typeof s.weatherAnswer === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.weatherAnswer) ? { weatherAnswer: s.weatherAnswer } : {}),
    ...(s.noRepeatFromLoop === true ? { noRepeatFromLoop: true } : {}),
    ...(s.accessOff === true ? { accessOff: true } : {}),
    ...(cleanExclude(s.exclude) ? { exclude: cleanExclude(s.exclude) } : {}),
    ...(s.safetyClear && Array.isArray(s.safetyClear.rules) && s.safetyClear.rules.length
      ? { safetyClear: { rules: s.safetyClear.rules.filter((x): x is string => typeof x === "string").slice(0, 4), armed: s.safetyClear.armed === true, ...(typeof s.safetyClear.label === "string" ? { label: cleanText(s.safetyClear.label, 160) } : {}) } }
      : {}),
  };
}
