/**
 * A tap on a server chip: apply what the option says, build exactly the stored route, and answer from the real
 * verdict. No model call, nothing billed. A tap never ends in "I couldn't": a refused build says why and offers
 * other ways, and when there is none to offer, the model's turn takes over (a handoff).
 */
import { formatClock, tzOffsetMin } from "@/lib/walk/clock";
import { makeBudget, type RoutingBudget } from "@/lib/walk/routing-budget";
import type { RuleResult, Verdict } from "@/lib/walk/rule-verdict";

import { shapeLine } from "./default-shape";
import { chipKind, matchOption, reasonLine, renderOffer, type Offer, type OfferSettings } from "./offers";
import { TURN_ROUTING_CALLS } from "./route-check";
import { describeRule } from "./rule-labels";
import { isHebrew } from "./safety-diff";
import { zoneOf, type AssistantState } from "./state";
import { acceptOffer } from "./tools";
import { logTool, type TurnResult } from "./turn";

export const isOfferTap = (state: AssistantState, message: string): boolean => matchOption(state.offer, message) >= 0;

/** The model's turn must plan again: `note` is the server's own words (no place names, so it can be trusted). */
export interface Handoff {
  handoff: { state: AssistantState; note: string };
}

export const isHandoff = (r: TurnResult | Handoff): r is Handoff => "handoff" in r;

/** Why a build failed, in fixed words: a tool error can carry a place name, which must not enter the instructions. */
function whyFailed(error: string | undefined): string {
  if (!error) return "the checked route breaks one of the walker's rules";
  if (/themed walk|walker asked for/.test(error)) return "a stop does not fit the walk's theme";
  if (/sit-down meals/.test(error)) return "it had two sit-down meals";
  if (/walker said no/.test(error)) return "it had a place the walker said no to";
  if (/no valid stop ids/.test(error)) return "its places are no longer stored, so search for them again";
  if (/too long to walk/.test(error)) return "it came out far too long to walk";
  return "the route could not be built or broke one of the walker's rules";
}

/** One sentence per place that is closed when the walker gets there. */
function closedLines(verdict: Verdict | undefined, hebrew: boolean): string[] {
  const shut = verdict?.rules.find((r) => r.rule === "open_hours" && r.status === "not_met")?.stops ?? [];
  return shut.map((s) => {
    if (s.closedAt) return hebrew ? `${s.name} סגור בשעת ההגעה (${s.closedAt}).` : `${s.name} is closed when you would get there (${s.closedAt}).`;
    if (s.closesAt) return hebrew ? `${s.name} נסגר ב־${s.closesAt}, לפני שהביקור שם מסתיים.` : `${s.name} closes at ${s.closesAt}, before the visit would end.`;
    return hebrew ? `${s.name} נסגר באמצע הביקור.` : `${s.name} closes during the visit.`;
  });
}

/** The built walk, stop by stop with its arrival time when the start is known, and about when it ends. */
function stopLines(verdict: Verdict, stops: Array<{ id: string; name: string }>, state: AssistantState, hebrew: boolean): string {
  if (!stops.length) return "";
  const arrive = new Map((verdict.schedule ?? []).map((s) => [s.id, s.arrive]));
  const lines = stops.map((s, i) => `${i + 1}. ${s.name}${arrive.get(s.id) ? ` · ${arrive.get(s.id)}` : ""}`);
  // The same start the stop times were worked out from.
  const startAt = verdict.schedule?.length ? (verdict.startAssumedAt ?? state.params.startAt) : undefined;
  if (startAt !== undefined) {
    const zone = zoneOf(state.params, startAt);
    const end = formatClock(startAt + verdict.totalMin * 60000, (zone ? tzOffsetMin(zone, startAt) : null) ?? 0);
    lines.push(hebrew ? `סיום בערך ב־${end}` : `Finish around ${end}`);
  }
  return lines.join("\n");
}

/** What the walker accepted with the failed tap travels with the follow-up chips, whose routes were checked with it. */
function carrying(offer: Offer, set: OfferSettings): Offer {
  const { drop, acceptRoughKm } = set;
  if (!drop?.length && acceptRoughKm === undefined) return offer;
  return {
    ...offer,
    options: offer.options.map((o) => ({
      ...o,
      set: {
        ...o.set,
        ...(drop?.length ? { drop: [...new Set([...drop, ...(o.set?.drop ?? [])])] } : {}),
        ...(acceptRoughKm !== undefined && o.set?.acceptRoughKm === undefined ? { acceptRoughKm } : {}),
      },
    })),
  };
}

/** A tap that built nothing changes no rule: only the start time and the weather answer stay. */
function keepRules(after: AssistantState, before: AssistantState, set: OfferSettings): AssistantState {
  const params: Record<string, unknown> = { ...after.params };
  for (const key of [...(set.drop ?? []), ...(set.acceptRoughKm !== undefined ? ["acceptRoughKm" as const] : [])]) {
    const old = (before.params as Record<string, unknown>)[key];
    if (old === undefined) delete params[key];
    else params[key] = old;
  }
  return { ...after, params: params as AssistantState["params"], noRepeatFromLoop: before.noRepeatFromLoop, chosen: before.chosen };
}

export async function runOfferTurn(input: { state: AssistantState; message: string; budget?: RoutingBudget }): Promise<TurnResult | Handoff | null> {
  const offer = input.state.offer;
  const index = matchOption(offer, input.message);
  if (!offer || index < 0) return null;
  const hebrew = isHebrew(input.message);
  // A pending safety confirm is answered only by its own button: this tap is not it.
  const state: AssistantState = { ...input.state, offer: undefined, lastOffer: offer, safetyClear: undefined };
  const run = await acceptOffer(index, state, input.budget ?? makeBudget(TURN_ROUTING_CALLS));
  const out = JSON.parse(run.output) as { verdict?: Verdict; not_checked?: RuleResult[]; error?: string; offered_km?: number; found_km?: number };
  const next: AssistantState = { ...run.state, lastOffer: undefined };
  // One line per tap, so a refusal can be traced in the server log (tool output is summarised, never printed whole).
  logTool(`offer_tap_${chipKind(offer.options[index])}`, run.output);

  if (run.action && out.verdict) {
    const unchecked = (out.not_checked ?? []).filter((r) => !(r.rule === "open_hours" && r.status === "not_checked")).map((r) => describeRule(r.rule, r.status, hebrew));
    const km = Math.round(out.verdict.walkKm * 10) / 10;
    const min = Math.round(out.verdict.totalMin);
    const reply = [
      hebrew ? `בניתי את מה שבחרת: ${km} ק״מ · ${min} דק׳.` : `Built what you picked: ${km} km · ${min} min.`,
      stopLines(out.verdict, run.action.stops, next, hebrew),
      shapeLine(next.appShape, hebrew),
      unchecked.length ? `${hebrew ? "⚠ לא הצלחתי לאמת עד הסוף" : "⚠ Could not fully verify"}: ${unchecked.join(", ")}` : "",
    ].filter(Boolean).join("\n\n");
    return { reply, state: next, action: run.action, billedMicros: 0 };
  }

  if (run.offer && run.drift) {
    // The route came out different from the one on the chip: show the real numbers and ask before building.
    // Said in full, so it reads right even when the walker never saw the first estimate.
    const foundMin = Math.round(run.offer.options[0]?.totalMin ?? 0);
    const took = foundMin ? (hebrew ? ` · ${foundMin} דק׳` : ` · ${foundMin} min`) : "";
    return {
      reply: hebrew
        ? `ההערכה הראשונה שלי הייתה ${run.drift.offeredKm} ק״מ. בבדיקה על השבילים עצמם המסלול יצא ${run.drift.foundKm} ק״מ${took}. לא בניתי אותו בלי לשאול: לבנות אותו כך?`
        : `My first estimate was ${run.drift.offeredKm} km. Checked on the actual paths, the route comes out ${run.drift.foundKm} km${took}. I did not build it without asking: build it like this?`,
      state: { ...next, offer: run.offer },
      choices: run.offer.options.map((o) => o.label),
      billedMicros: 0,
    };
  }

  // Nothing was built. Say why and offer what the check found; the settings of the failed tap are not kept.
  const set = offer.options[index].set ?? {};
  const failed = keepRules(next, input.state, set);
  const draft = run.offerDraft ?? undefined;
  const fresh = draft && failed.origin ? renderOffer(draft, failed.origin, hebrew) : undefined;
  if (draft && fresh) {
    const chips = carrying(fresh, set);
    const reply = [
      reasonLine(draft, hebrew),
      closedLines(out.verdict, hebrew).join("\n"),
      hebrew ? "המפה לא השתנתה. אפשר לבחור אחת מהאפשרויות למטה, או לכתוב לי מה לשנות." : "The map has not changed. Pick one of the options below, or tell me what to change.",
    ].filter(Boolean).join("\n\n");
    return { reply, state: { ...failed, offer: chips }, choices: chips.options.map((o) => o.label), billedMicros: 0 };
  }
  const closed = closedLines(out.verdict, false).length ? " Some of its places are closed when the walker would get there: choose places that are open." : "";
  return {
    handoff: {
      state: failed,
      note: `\nThe walker's message is a tap on one of the app's own options. Building that option failed: ${whyFailed(out.error)}.${closed} Keep what they chose, plan again and build in this turn, and say in one sentence why the tapped option did not work.`,
    },
  };
}
