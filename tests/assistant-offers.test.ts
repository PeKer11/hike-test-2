// A tap on a server chip builds exactly what the chip said: no model call, no second routing, same distance.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordinates } from "@/lib/types";
import { FALAFEL, GAN_MEIR, ladder, START } from "./helpers/ladder";

vi.mock("server-only", () => ({}));
let router = ladder();
const routed = vi.fn();
vi.mock("@/lib/walk/ors-route", () => ({
  orsRoute: (w: Coordinates[], avoid: never) => {
    routed();
    return router(w, avoid);
  },
  isRouteCached: () => false,
  routeDetail: () => undefined,
  joinRouteDetail: () => {},
}));
vi.mock("@/lib/api/ors-client", () => ({
  getMatrix: vi.fn(async () => {
    throw new Error("no network in tests");
  }),
}));

import { isHandoff, runOfferTurn, isOfferTap } from "@/lib/assistant/offer-turn";
import type { TurnResult } from "@/lib/assistant/turn";
import { CLAIMS_A_ROUTE, giveUp } from "@/lib/assistant/offers";
import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { runTool } from "@/lib/assistant/tools";
import { runAssistantTurn } from "@/lib/assistant/turn";
import { accessRules } from "@/lib/walk/access-rules";

/** A tap answered by the server itself (not handed to the model). */
const tapped = async (input: Parameters<typeof runOfferTurn>[0]): Promise<TurnResult | null> => {
  const r = await runOfferTurn(input);
  if (r && isHandoff(r)) throw new Error(`handed to the model: ${r.handoff.note}`);
  return r;
};
const state = (params: AssistantState["params"] = {}): AssistantState => ({
  ...EMPTY_STATE,
  origin: START,
  limitsSettled: true,
  params,
  candidates: [
    { id: "c1", name: "גן מאיר", coordinates: GAN_MEIR, category: "park", placeId: "g1" },
    { id: "c2", name: "הפלאפל", coordinates: FALAFEL, category: "food", placeId: "g2" },
  ],
});
const choice = { provider: "openai", model: "gpt-5.5" } as never;
const tool = (name: string, args: unknown, id = name) => ({ content: null, toolCalls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }], inTok: 1, outTok: 1 });
const say = (content: string) => ({ content, toolCalls: [], inTok: 1, outTok: 1 });
const script = (...replies: unknown[]) => vi.fn(async () => replies.shift() as never);
const ask = (s: AssistantState, text: string, call: never) => runAssistantTurn({ summary: null, history: [{ role: "user", content: text }], state: s, choice }, { call });
const BOTH = { stop_ids: ["c1", "c2"] };
/** A loop over the time limit: build_walk refuses it and the alternatives become chips. */
const refused = () => ask(state({ endDistanceKm: 0, timeMinutes: 60 }), "תבנה לי סיבוב עם שני המקומות", script(tool("build_walk", BOTH), say("מה תרצה?")) as never);

beforeEach(() => {
  router = ladder();
  routed.mockClear();
});

describe("server-owned offers", () => {
  it("a refused route gives server chips with the checked distances, and the reason is said first", async () => {
    const r = await refused();
    expect(r.state.offer).toBeDefined();
    expect(r.choices).toEqual(r.state.offer!.options.map((o) => o.label));
    for (const o of r.state.offer!.options) expect(o.verdict!.broken).toBe(false);
    expect(r.reply.startsWith("המסלול שבדקתי לא עומד בכללים שלך")).toBe(true);
  });

  it("an offer made before the limits were discussed still builds on a tap", async () => {
    const first = await ask({ ...state({ endDistanceKm: 0, timeMinutes: 60 }), limitsSettled: false }, "כמה זה ייקח", script(tool("estimate_walk", BOTH), say("מה תרצה?")) as never);
    const r = await tapped({ state: first.state, message: first.choices![0] });
    expect(r!.action).toBeDefined();
  });

  it("the server's chips replace chips the model offers in the same turn", async () => {
    const call = script(tool("build_walk", BOTH), tool("offer_choices", { options: ["משהו אחר", "עוד משהו"] }), say("בחר"));
    const r = await ask(state({ endDistanceKm: 0, timeMinutes: 60 }), "תבנה", call as never);
    expect(r.choices).toEqual(r.state.offer!.options.map((o) => o.label));
  });

  it("the offer survives storage, and a tap builds it with no routing and the same distance", async () => {
    const first = await refused();
    const stored = asState(JSON.parse(JSON.stringify(first.state)));
    expect(stored.offer).toEqual(JSON.parse(JSON.stringify(first.state.offer)));
    const option = stored.offer!.options[0];
    expect(isOfferTap(stored, option.label)).toBe(true);
    routed.mockClear();
    const r = await tapped({ state: stored, message: option.label });
    expect(routed).not.toHaveBeenCalled();
    expect(r!.action!.stops.map((s) => s.id)).toEqual(option.stopIds);
    expect(r!.action!.geometry!.length).toBeGreaterThan(1);
    expect(r!.reply).toContain(`${Math.round(option.walkKm * 10) / 10} ק״מ`);
    expect(r!.state.offer).toBeUndefined();
    expect(r!.billedMicros).toBe(0);
  });

  it("a stored line that is gone is routed again, and a different distance is offered back, not built", async () => {
    const first = await refused();
    const offer = first.state.offer!;
    const option = { ...offer.options[0], walkKm: offer.options[0].walkKm + 3, geometry: undefined, verdict: undefined };
    const r = await tapped({ state: { ...first.state, offer: { ...offer, options: [option] } }, message: option.label });
    expect(r!.action).toBeUndefined();
    expect(r!.reply).toContain("לא בניתי אותו בלי לשאול");
    expect(r!.choices).toEqual(r!.state.offer!.options.map((o) => o.label));
  });

  it("accept_offer from a typed message builds that option", async () => {
    const first = await refused();
    const r = await ask(first.state, "כן, את הראשון", script(tool("accept_offer", { option: 1 }), say("בניתי")) as never);
    expect(r.action!.stops.map((s) => s.id)).toEqual(first.state.offer!.options[0].stopIds);
    expect(r.state.offer).toBeUndefined();
  });

  it("any other message clears the offer", async () => {
    const first = await refused();
    const r = await ask(first.state, "מה שלומך", script(say("טוב")) as never);
    expect(r.state.offer).toBeUndefined();
  });

  it("offer_choices refuses a distance the model wrote itself, and keeps plain choices", async () => {
    const bad = await runTool("offer_choices", JSON.stringify({ options: ["המסלול הארוך (3.1 ק״מ)", "הקצר"] }), state());
    expect(bad.choices).toBeUndefined();
    const ok = await runTool("offer_choices", JSON.stringify({ options: ["30 דקות", "שעה"] }), state());
    expect(ok.choices).toEqual(["30 דקות", "שעה"]);
    expect(CLAIMS_A_ROUTE.test("בלי חוות הסוסים (6.2 ק״מ)")).toBe(true);
  });

  it("an answered 'start later?' is not asked again that day", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const today = new Date().toISOString().slice(0, 10);
    const r = await runTool("check_weather", "{}", { ...state(), weatherAnswer: today });
    expect(JSON.parse(r.output)).toMatchObject({ accepted: true });
    expect(JSON.parse(r.output).recommendation).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("accepting rough ground keeps stroller mode, covers only that much, and only these stops", async () => {
    const detail = { steps: [], grades: [], surfaces: [{ code: 10, path: [{ lat: 32, lng: 34.8 }, { lat: 32.004, lng: 34.8 }] }] };
    const surface = (accept?: number) => accessRules(detail as never, "stroller", 2, undefined, accept).find((x) => x.rule === "surface")!;
    expect(surface().status).toBe("not_met");
    expect(surface(surface().value).status).toBe("met");
    expect(surface(0.1).status).toBe("not_met");
    const v = { ok: false, broken: true, rules: [surface()], walkKm: 2, walkMin: 30, visitMin: 0, totalMin: 30 };
    expect(giveUp(v, "surface").broken).toBe(false);
    const other = await runTool("estimate_walk", JSON.stringify({ stop_ids: ["c1"] }), { ...state({ access: "stroller", acceptRoughKm: 0.4 }), chosen: ["c1", "c2"] });
    expect(other.state.params.acceptRoughKm).toBeUndefined();
    expect(other.state.params.access).toBe("stroller");
  });
});

describe("what the walker reads after a tap, and a cut-off closing note (Binyamina chat, 2026-12-07)", () => {
  it("a tapped build names its stops in order, with arrival times and the finish when the start is known", async () => {
    const startAt = Date.UTC(2026, 11, 8, 8, 0); // 10:00 in Israel
    const first = await ask(state({ endDistanceKm: 0, timeMinutes: 60, startAt, timeZone: "Asia/Jerusalem" }), "תבנה לי סיבוב עם שני המקומות", script(tool("build_walk", BOTH), say("מה תרצה?")) as never);
    const option = first.state.offer!.options[0];
    const r = await tapped({ state: first.state, message: option.label });
    const names = r!.action!.stops.map((s, i) => `${i + 1}. ${s.name}`);
    for (const n of names) expect(r!.reply).toContain(n);
    expect(r!.reply.indexOf(names[0])).toBeLessThan(r!.reply.indexOf(names[names.length - 1]));
    expect(r!.reply).toMatch(/\d\. .+ · \d\d:\d\d/);
    expect(r!.reply).toMatch(/סיום בערך ב־\d\d:\d\d/);
  });

  it("a distance that changed on re-check says the first estimate and the real one, so it reads alone", async () => {
    const first = await refused();
    const offer = first.state.offer!;
    const option = { ...offer.options[0], walkKm: 2.9, geometry: undefined, verdict: undefined };
    const r = await tapped({ state: { ...first.state, offer: { ...offer, options: [option] } }, message: option.label });
    expect(r!.reply).toContain("ההערכה הראשונה שלי הייתה 2.9 ק״מ");
    expect(r!.reply).toMatch(/יצא \d+(\.\d)? ק״מ · \d+ דק׳/);
  });

  it("a closing note of one letter is replaced by what the model wrote with its chips", async () => {
    const question = "מצאתי סיבוב של 2.9 ק״מ, אבל כבר חושך: לצאת מחר בבוקר או עכשיו?";
    const withText = { ...tool("offer_choices", { options: ["מחר בבוקר", "עכשיו"] }), content: question };
    const r = await ask(state(), "תביא טיול יפה", script(withText, say("ס")) as never);
    expect(r.reply).toContain(question);
    expect(r.reply).not.toBe("ס");
    expect(r.choices).toEqual(["מחר בבוקר", "עכשיו"]);
  });

  it("a real closing note is kept", async () => {
    const withText = { ...tool("offer_choices", { options: ["מחר בבוקר", "עכשיו"] }), content: "רגע, בודק את מזג האוויר" };
    const r = await ask(state(), "תביא טיול יפה", script(withText, say("מתי נוח לכם לצאת? אפשר לבחור למטה.")) as never);
    expect(r.reply).toContain("מתי נוח לכם לצאת?");
    expect(r.reply).not.toContain("בודק את מזג האוויר");
  });
});

describe("B2: the kind of chip tapped is a fixed name", () => {
  it("names the kind from what the chip sets, never from its text", async () => {
    const { chipKind } = await import("@/lib/assistant/offers");
    const base = { label: "x", stopIds: ["c1"], walkKm: 1, totalMin: 10 };
    expect(chipKind({ ...base, set: { startNow: true, weatherAnswered: true } })).toBe("start_now");
    expect(chipKind({ ...base, set: { startAt: 5 } })).toBe("start_at");
    expect(chipKind({ ...base, set: { drop: ["noRepeat"] } })).toBe("give_up_noRepeat");
    expect(chipKind({ ...base, set: { acceptRoughKm: 1 } })).toBe("give_up_surface");
    expect(chipKind({ ...base, set: { weatherAnswered: true } })).toBe("keep_start");
    expect(chipKind(base)).toBe("stops");
  });
});

describe("B4: every remembered check keeps its line", () => {
  it("building the oldest of three checked sets reuses its stored line and routes nothing", async () => {
    let st = state();
    for (const ids of [["c1"], ["c2"], ["c1", "c2"]]) st = (await runTool("estimate_walk", JSON.stringify({ stop_ids: ids }), st)).state;
    expect(st.checks).toHaveLength(3);
    for (const c of st.checks!) expect(c.geometry?.length).toBeGreaterThan(1);
    routed.mockClear();
    const built = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1"] }), st);
    expect(routed).not.toHaveBeenCalled();
    expect(built.action?.geometry?.length).toBeGreaterThan(1);
  });
});

describe("B6: with no route from the router, the time limit still applies to the estimate", () => {
  const down = () => {
    router = (() => {
      throw new Error("router down");
    }) as never;
  };
  it("a loop over its time limit is refused on the estimate, not built unchecked", async () => {
    down();
    const r = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), state({ endDistanceKm: 0, timeMinutes: 20 }));
    expect(r.action).toBeUndefined();
    const out = JSON.parse(r.output);
    expect(out.verdict.unavailable).toBe(true);
    expect(out.verdict.rules.find((x: { rule: string }) => x.rule === "time")).toMatchObject({ status: "not_met" });
  });
  it("within the limit it is still built, the time rule only 'partial' (estimate)", async () => {
    down();
    const r = await runTool("build_walk", JSON.stringify({ stop_ids: ["c1", "c2"] }), state({ endDistanceKm: 0, timeMinutes: 300 }));
    expect(r.action).toBeDefined();
  });
});
