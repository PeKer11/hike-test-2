/**
 * A tap on a server chip: apply what the option says, build exactly the stored route, and answer from the real
 * verdict. No model call, nothing billed.
 */
import { makeBudget, type RoutingBudget } from "@/lib/walk/routing-budget";
import type { RuleResult, Verdict } from "@/lib/walk/rule-verdict";

import { matchOption } from "./offers";
import { TURN_ROUTING_CALLS } from "./route-check";
import { describeRule } from "./rule-labels";
import { isHebrew } from "./safety-diff";
import type { AssistantState } from "./state";
import { acceptOffer } from "./tools";
import type { TurnResult } from "./turn";

export const isOfferTap = (state: AssistantState, message: string): boolean => matchOption(state.offer, message) >= 0;

export async function runOfferTurn(input: { state: AssistantState; message: string; budget?: RoutingBudget }): Promise<TurnResult | null> {
  const offer = input.state.offer;
  const index = matchOption(offer, input.message);
  if (!offer || index < 0) return null;
  const hebrew = isHebrew(input.message);
  // A pending safety confirm is answered only by its own button: this tap is not it.
  const state: AssistantState = { ...input.state, offer: undefined, lastOffer: offer, safetyClear: undefined };
  const run = await acceptOffer(index, state, input.budget ?? makeBudget(TURN_ROUTING_CALLS));
  const out = JSON.parse(run.output) as { verdict?: Verdict; not_checked?: RuleResult[]; error?: string; offered_km?: number; found_km?: number };
  const next: AssistantState = { ...run.state, lastOffer: undefined };

  if (run.action && out.verdict) {
    const unchecked = (out.not_checked ?? []).filter((r) => !(r.rule === "open_hours" && r.status === "not_checked")).map((r) => describeRule(r.rule, r.status, hebrew));
    const km = Math.round(out.verdict.walkKm * 10) / 10;
    const min = Math.round(out.verdict.totalMin);
    const reply = [
      hebrew ? `בניתי את מה שבחרת: ${km} ק״מ · ${min} דק׳.` : `Built what you picked: ${km} km · ${min} min.`,
      unchecked.length ? `${hebrew ? "⚠ לא הצלחתי לאמת עד הסוף" : "⚠ Could not fully verify"}: ${unchecked.join(", ")}` : "",
    ].filter(Boolean).join("\n\n");
    return { reply, state: next, action: run.action, billedMicros: 0 };
  }

  if (run.offer && run.drift) {
    // The route came out different from the one on the chip: show the real numbers and ask before building.
    return {
      reply: hebrew
        ? `בדקתי שוב והמסלול יצא ${run.drift.foundKm} ק״מ ולא ${run.drift.offeredKm}. לא בניתי אותו בלי לשאול.`
        : `I checked again and the route came out ${run.drift.foundKm} km, not ${run.drift.offeredKm}. I did not build it without asking.`,
      state: { ...next, offer: run.offer },
      choices: run.offer.options.map((o) => o.label),
      billedMicros: 0,
    };
  }

  return {
    reply: hebrew
      ? "לא הצלחתי לבנות כרגע את מה שבחרת, והמפה לא השתנתה. אפשר לבקש שאבדוק שוב."
      : "I couldn't build what you picked right now, so the map has not changed. Ask me to check again.",
    state: next,
    billedMicros: 0,
  };
}
