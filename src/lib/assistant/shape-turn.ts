import { makeBudget, type RoutingBudget } from "@/lib/walk/routing-budget";
import type { RuleResult, Verdict } from "@/lib/walk/rule-verdict";
import { noRetraceFromText, routeShapeFromText } from "@/lib/walk/chat/constraints";

import { TURN_ROUTING_CALLS, type Alternative } from "./route-check";
import { describeRule } from "./rule-labels";
import { isHebrew } from "./safety-diff";
import type { AssistantState } from "./state";
import { runTool } from "./tools";
import type { TurnResult } from "./turn";

/** The choice the server offers when a loop has to walk a street twice: "accept it with the repeat". */
const ACCEPT_HE = /^לאשר עם ([\d.]+) ק״מ חוזרים$/u;
const ACCEPT_EN = /^accept with ([\d.]+) km repeated$/i;

export const acceptRepeatLabel = (km: number, hebrew: boolean) => (hebrew ? `לאשר עם ${km} ק״מ חוזרים` : `Accept with ${km} km repeated`);

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Whether the words alone are for the server to answer: only then is a shape turn worth its lock. */
export const isShapeMessage = (message: string): boolean => {
  const text = message.trim();
  return ACCEPT_HE.test(text) || ACCEPT_EN.test(text) || routeShapeFromText(text).only;
};

/**
 * "Make it circular" (and the "accept the repeat" tap that may follow) on a walk whose stops are already chosen: the
 * server re-routes the chosen stops as a loop and answers from the real verdict. No model call, nothing billed.
 * Returns null when the message is anything else; the model handles it.
 */
export async function runShapeTurn(
  input: { state: AssistantState; message: string; budget?: RoutingBudget; /** A walk is in progress: without its start there is nowhere honest to close a loop. */ walking?: boolean },
  // Kept so a caller can pass the model call it would otherwise make; a shape turn never uses it.
  deps: { call?: unknown } = {},
): Promise<TurnResult | null> {
  void deps;
  const { message } = input;
  // A shape message answers nothing that was offered before it.
  let state: AssistantState = { ...input.state, offer: undefined };
  if (!state.chosen.length || !state.origin || !state.limitsSettled) return null;
  if (input.walking && !state.loopHome) return null;
  const text = message.trim();
  const accept = ACCEPT_HE.test(text) || ACCEPT_EN.test(text);
  const shape = routeShapeFromText(text, { walking: input.walking });
  // "No street twice" alone changes a loop here; on a one-way walk the model handles it (no loop is invented).
  const isLoop = shape.loop === true || (shape.loop === null && state.params.endDistanceKm === 0);
  if (!accept && !(shape.only && isLoop)) return null;
  const hebrew = isHebrew(text);
  // A pending safety confirm is answered only by its own button: this message is not it.
  if (state.safetyClear) state = { ...state, safetyClear: undefined };
  const budget = input.budget ?? makeBudget(TURN_ROUTING_CALLS);

  const args: Record<string, unknown> = accept
    ? { clear: ["no_repeat"] }
    : {
        end_distance_km: 0,
        // Said in words, or a loop that was set before "a loop means no street twice": the walker wants a real loop now.
        ...(noRetraceFromText(text) || (state.params.endDistanceKm === 0 && state.params.noRepeat === undefined) ? { no_repeat: true } : {}),
      };
  const set = await runTool("set_walk_params", JSON.stringify(args), state, budget);
  if (JSON.parse(set.output).error) return null; // a loop conflicts with another rule: the model asks which one wins
  state = set.state;

  const build = await runTool("build_walk", JSON.stringify({ stop_ids: state.chosen }), state, budget);
  state = build.state;
  const out = JSON.parse(build.output) as { verdict?: Verdict; alternatives?: Alternative[]; not_checked?: RuleResult[]; error?: string };
  const v = out.verdict;
  const repeat = (verdict?: Verdict) => verdict?.rules.find((r) => r.rule === "no_repeat");

  if (build.action && v) {
    const min = Math.round(v.totalMin);
    const km = round1(v.walkKm);
    const how = accept
      ? hebrew ? `, עם חזרה על חלק מהרחוב` : `, walking part of a street twice`
      : state.params.noRepeat
        ? hebrew ? ", בלי לחזור על אותו רחוב" : ", with no street twice"
        : "";
    const unchecked = (out.not_checked ?? []).filter((r) => !(r.rule === "open_hours" && r.status === "not_checked")).map((r) => describeRule(r.rule, r.status, hebrew));
    const reply = [
      hebrew ? `בניתי מסלול מעגלי: ${min} דק׳ · ${km} ק״מ${how}.` : `I built a loop: ${min} min · ${km} km${how}.`,
      unchecked.length ? `${hebrew ? "⚠ לא הצלחתי לאמת עד הסוף" : "⚠ Could not fully verify"}: ${unchecked.join(", ")}` : "",
    ].filter(Boolean).join("\n\n");
    return { reply, state, action: build.action, billedMicros: 0 };
  }

  if (!v || v.unavailable) {
    const reply = hebrew
      ? "לא הצלחתי לבדוק כרגע את המסלול המעגלי, אז המפה לא השתנתה. אפשר לנסות שוב בעוד רגע."
      : "I couldn't check the loop right now, so the map has not changed. Try again in a moment.";
    return { reply, state, billedMicros: 0 };
  }

  // The route breaks a rule: say which one with the real numbers, and offer only what was checked.
  const lines: string[] = [];
  const choices: string[] = [];
  const rep = repeat(v);
  if (rep?.status === "not_met") {
    const km = round1(rep.value ?? 0);
    lines.push(hebrew ? `לא מצאתי דרך מעגלית בלי ללכת שוב ${km} ק״מ באותו רחוב.` : `I found no loop that avoids walking ${km} km of the same street twice.`);
  }
  for (const r of v.rules.filter((x) => x.status === "not_met")) {
    if (r.rule === "time") lines.push(hebrew ? `המסלול המעגלי לוקח ${Math.round(v.totalMin)} דק׳ (ביקשת ${Math.round(r.limit ?? state.params.timeMinutes ?? 0)}).` : `The loop takes ${Math.round(v.totalMin)} min (you asked for ${Math.round(r.limit ?? state.params.timeMinutes ?? 0)}).`);
    else if (r.rule === "max_walk") lines.push(hebrew ? `המסלול המעגלי ${round1(v.walkKm)} ק״מ (ביקשת עד ${r.limit ?? state.params.maxWalkKm}).` : `The loop is ${round1(v.walkKm)} km (you asked for at most ${r.limit ?? state.params.maxWalkKm}).`);
    else if (r.rule !== "no_repeat") lines.push(hebrew ? `המסלול המעגלי לא עומד בכלל: ${describeRule(r.rule, r.status, true)}.` : `The loop breaks a rule: ${describeRule(r.rule, r.status)}.`);
  }
  const names = new Map(state.candidates.map((c) => [c.name, c.name]));
  for (const alt of out.alternatives ?? []) {
    const dropped = alt.option.startsWith("drop ") ? alt.option.slice(5) : null;
    if (dropped && names.has(dropped)) choices.push(hebrew ? `בלי ${dropped}` : `Without ${dropped}`);
  }
  if (rep?.status === "not_met") choices.push(acceptRepeatLabel(round1(rep.value ?? 0), hebrew));
  return {
    reply: lines.join(" ") || (hebrew ? "המסלול המעגלי לא עומד בכל הכללים שלך, אז המפה לא השתנתה." : "The loop does not meet all your rules, so the map has not changed."),
    state,
    ...(choices.length ? { choices: [...new Set(choices)].slice(0, 4) } : {}),
    billedMicros: 0,
  };
}
