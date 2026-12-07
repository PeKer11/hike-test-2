/**
 * The default shape of an open-ended walk built in the chat: a loop with as little repeated street as possible.
 * It is the app's choice, not the walker's, so it is SOFT: `params.appLoop` marks it, and
 *   - a repeat on it is never a broken rule (rule-verdict `soft`), the server says in one line how much repeats;
 *   - if the loop is the reason a rule breaks, the same walk is built without it (tools.ts), never refused for it;
 *   - any word of the walker about the shape (loop, no street twice, an end point, one way, "not a loop") ends it.
 * A loop the walker asked for has no `appLoop` and stays as strict as before.
 */
import type { AssistantState, Candidate } from "./state";

/** What rules the default loop out for these stops, whatever else the walk has been through (see `applyDefaultShape`). */
function ruledOut(state: AssistantState, stops: Candidate[], searching: boolean): boolean {
  const p = state.params;
  const cur = state.current;
  if (p.noLoop || p.order?.endAt || p.transit?.back || state.loopHome || cur?.source === "walking" || cur?.source === "saved") return true;
  if (!searching && stops.length < 2) return true;
  return stops.some((c) => c.lodging === true || c.addressLike === true);
}

/**
 * The default for an open walk (`stops`: the stops chosen so far; a search for stops passes the must-have ones and
 * `searching`). It is put on the tool's own copy of the state, in place. Not when the walker or the app's saved limits
 * said anything about where the walk ends or how streets repeat, for one place (A to B), for a destination that is
 * somewhere to sleep or an address, nor for a walk in progress or a saved one; a walk on the map keeps its shape while
 * its own stops are being edited. A default already on the state is taken off when the stops no longer fit it.
 */
export function applyDefaultShape(state: AssistantState, stops: Candidate[], searching = false): void {
  const p = state.params;
  if (ruledOut(state, stops, searching)) {
    dropAppLoop(state);
    return;
  }
  if (p.appLoop || state.appLoopTried || p.endDistanceKm !== undefined || p.noRepeat !== undefined) return;
  if (state.current && stops.some((c) => state.current!.ids.includes(c.id))) return;
  state.params = { ...p, endDistanceKm: 0, noRepeat: true, appLoop: true };
  state.noRepeatFromLoop = true;
}

/** Takes the app's own loop off again (the loop and the no-repeat it implied); a walker's loop is left alone. */
export function dropAppLoop(state: AssistantState): void {
  if (!state.params.appLoop) return;
  const { appLoop: _app, ...params } = state.params;
  if (params.endDistanceKm === 0) delete params.endDistanceKm;
  if (state.noRepeatFromLoop) delete params.noRepeat;
  delete state.noRepeatFromLoop;
  state.params = params;
}

/** The one short line that says what the default loop came to; empty when it is a clean loop or not the default. */
export function shapeLine(shape: AssistantState["appShape"], hebrew: boolean): string {
  if (!shape) return "";
  if (shape.open) return hebrew ? "מסלול מעגלי לא התאים לכללים שלך, אז בניתי מסלול רגיל." : "A loop did not fit your rules, so I built a normal walk.";
  const km = Math.round((shape.repeatKm ?? 0) * 10) / 10;
  if (!km) return "";
  return hebrew ? `לא מצאתי מעגל נקי לגמרי: כ־${km} ק״מ חוזרים על אותו רחוב.` : `I found no fully clean loop: about ${km} km walks the same street twice.`;
}
