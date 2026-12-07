/**
 * Offers the server owns. When a route breaks a rule, or the weather says to start later, the ways forward are kept
 * in the chat state with the numbers from the real check. The server writes the chip labels, and a tap builds
 * exactly the stored option: it never plans the walk again from the words on the chip.
 */
import type { Coordinates } from "@/lib/types";
import { haversineDistance } from "@/lib/utils/geo";
import type { RuleId, Verdict } from "@/lib/walk/rule-verdict";

import { describeRule } from "./rule-labels";

/** A rule the walker can give up with one tap. Safety rules are never here: they keep their two-step confirm. */
export type Droppable = "noRepeat" | "timeMinutes" | "maxWalkKm" | "avoidStreets" | "viaStreets";

export const DROP_FOR_RULE: Partial<Record<RuleId, Droppable>> = {
  no_repeat: "noRepeat",
  time: "timeMinutes",
  max_walk: "maxWalkKm",
  avoid_streets: "avoidStreets",
  via_streets: "viaStreets",
};

export type OfferWhat =
  | { kind: "drop"; name: string }
  | { kind: "swap"; from: string; to: string }
  | { kind: "giveUp"; rule: RuleId; amount?: number }
  | { kind: "startAt"; at: string; tomorrow: boolean }
  | { kind: "startNow" }
  | { kind: "keepStart" };

export interface OfferSettings {
  startAt?: number;
  startNow?: boolean;
  drop?: Droppable[];
  /** Rough ground (km) accepted for this walk; the stroller / wheelchair routing stays on. */
  acceptRoughKm?: number;
  /** The walker answered the "start later?" question: do not ask it again today. */
  weatherAnswered?: boolean;
}

export interface DraftOption {
  what: OfferWhat;
  stopIds: string[];
  walkKm: number;
  totalMin: number;
  /** The checked verdict as it reads once the settings are applied. */
  verdict?: Verdict;
  /** The checked line for `stopIds`. */
  geometry?: Coordinates[];
  set?: OfferSettings;
}

export interface OfferDraft {
  kind: "route" | "weather";
  /** The rules the checked route broke. */
  broken: Array<{ rule: RuleId; value?: number }>;
  options: DraftOption[];
}

export interface OfferOption extends Omit<DraftOption, "what"> {
  label: string;
}

export interface Offer {
  /** Where the options were checked from. */
  origin: Coordinates;
  options: OfferOption[];
}

export const MAX_OFFER_OPTIONS = 3;
export const MAX_OFFER_POINTS = 1500;
const MAX_LABEL = 70;
const MAX_NAME = 30;
/** A re-checked route this much longer or shorter than the offered one is not what the walker accepted. */
const DRIFT_KM = 0.3;
const DRIFT_SHARE = 0.1;
/** Further than this from where the options were checked, their stored lines no longer start at the walker. */
export const OFFER_ORIGIN_M = 50;
/** A tap on a chip builds from the offer's own start while the walker is within this distance of it. */
export const OFFER_TAP_SAME_START_M = 300;
/** Rules whose answer depends on the clock: a new start time makes an older verdict stale. */
export const CLOCK_RULES = new Set<RuleId>(["open_hours", "stop_time", "end_by", "meal", "transit"]);

const round1 = (n: number) => Math.round(n * 10) / 10;
const short = (name: string) => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name);

export function drifted(offeredKm: number, km: number): boolean {
  return Math.abs(km - offeredKm) > Math.max(DRIFT_KM, offeredKm * DRIFT_SHARE);
}

/** The verdict after the walker gives a rule up (rough ground stays listed, as accepted). */
export function giveUp(v: Verdict, rule: RuleId): Verdict {
  const rules =
    rule === "surface"
      ? v.rules.map((r) => (r.rule === "surface" && r.status === "not_met" ? { ...r, status: "met" as const, detail: `${r.value ?? 0} km of rough ground, accepted by the walker` } : r))
      : v.rules.filter((r) => r.rule !== rule);
  return { ...v, rules, broken: rules.some((r) => r.status === "not_met"), ok: rules.every((r) => r.status === "met") };
}

export function optionLabel(o: DraftOption, hebrew: boolean): string {
  const km = round1(o.walkKm);
  const w = o.what;
  if (w.kind === "drop") return hebrew ? `בלי ${short(w.name)} (${km} ק״מ)` : `Without ${short(w.name)} (${km} km)`;
  if (w.kind === "swap") return hebrew ? `${short(w.to)} במקום ${short(w.from)} (${km} ק״מ)` : `${short(w.to)} instead of ${short(w.from)} (${km} km)`;
  if (w.kind === "startAt") return hebrew ? `לצאת ${w.tomorrow ? "מחר " : ""}ב־${w.at}` : `Start ${w.tomorrow ? "tomorrow " : ""}at ${w.at}`;
  if (w.kind === "startNow") return hebrew ? "לצאת עכשיו בכל זאת" : "Start now anyway";
  if (w.kind === "keepStart") return hebrew ? "להשאיר את שעת היציאה" : "Keep my start time";
  const amount = w.amount === undefined ? "" : `${round1(w.amount)}`;
  if (w.rule === "surface") return hebrew ? `גם עם ${amount} ק״מ שטח לא סלול (${km} ק״מ)` : `With ${amount} km rough ground (${km} km)`;
  if (w.rule === "no_repeat") return hebrew ? `גם עם ${amount} ק״מ חוזרים (${km} ק״מ)` : `With ${amount} km repeated (${km} km)`;
  if (w.rule === "time") return hebrew ? `גם אם זה ${Math.round(o.totalMin)} דק׳ (${km} ק״מ)` : `Even at ${Math.round(o.totalMin)} min (${km} km)`;
  if (w.rule === "max_walk") return hebrew ? `גם אם זה ${km} ק״מ` : `Even at ${km} km`;
  return hebrew ? `בלי הכלל: ${describeRule(w.rule, undefined, true)} (${km} ק״מ)` : `Without the rule: ${describeRule(w.rule)} (${km} km)`;
}

export function renderOffer(draft: OfferDraft, origin: Coordinates, hebrew: boolean): Offer | undefined {
  const seen = new Set<string>();
  const options: OfferOption[] = [];
  for (const o of draft.options) {
    const label = optionLabel(o, hebrew).slice(0, MAX_LABEL);
    if (seen.has(label)) continue;
    seen.add(label);
    const { what: _what, geometry, ...rest } = o;
    options.push({ ...rest, label, ...(geometry && geometry.length <= MAX_OFFER_POINTS ? { geometry } : {}) });
    if (options.length === MAX_OFFER_OPTIONS) break;
  }
  return options.length ? { origin, options } : undefined;
}

/** The server's own first sentence about a refused route, so the reason is always said. */
export function reasonLine(draft: OfferDraft, hebrew: boolean): string {
  if (draft.kind !== "route" || !draft.broken.length) return "";
  const parts = draft.broken.map(({ rule, value }) => {
    if (rule === "surface" && value) return hebrew ? `יש בו ${round1(value)} ק״מ בשטח לא סלול או מרוצף באבנים` : `${round1(value)} km of it is rough, unpaved or cobbled`;
    if (rule === "no_repeat" && value) return hebrew ? `${round1(value)} ק״מ ממנו חוזרים על אותו רחוב` : `${round1(value)} km of it walks the same street twice`;
    return describeRule(rule, "not_met", hebrew);
  });
  return hebrew ? `המסלול שבדקתי לא עומד בכללים שלך: ${parts.join(", ")}.` : `The route I checked does not meet your rules: ${parts.join(", ")}.`;
}

export const needsFreshCheck = (o: OfferOption, setsClock: boolean): boolean => setsClock && Boolean(o.verdict?.rules.some((r) => CLOCK_RULES.has(r.rule)));

/** A fixed name for the kind of chip tapped, for the server log (never its text). */
export function chipKind(o: { set?: OfferOption["set"] }): string {
  const set = o.set ?? {};
  if (set.startAt !== undefined) return "start_at";
  if (set.startNow) return "start_now";
  if (set.drop?.length) return `give_up_${set.drop[0]}`;
  if (set.acceptRoughKm !== undefined) return "give_up_surface";
  if (set.weatherAnswered) return "keep_start";
  return "stops";
}

export const matchOption = (offer: Offer | undefined, message: string): number => offer?.options.findIndex((o) => o.label === message.trim()) ?? -1;

export const movedFrom = (offer: Offer, origin: Coordinates): boolean => haversineDistance(offer.origin, origin) > OFFER_ORIGIN_M;

/** A distance or duration written next to a route: only the server may put one on a chip. */
export const CLAIMS_A_ROUTE = /\([^)]*\d[^)]*(ק.{0,2}מ|\bkm\b|דק|\bmin\b)[^)]*\)|\d\.\d+\s*(ק["״'’]?מ|km\b)/i;
