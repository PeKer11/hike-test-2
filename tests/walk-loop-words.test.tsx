/**
 * Re-review MUST 2 and SHOULD 5: while walking, "back to where I started" is heading back. A loop needs a loop word
 * ("מעגלי", "סיבוב", "loop") or the route as the subject ("שהמסלול יחזור…"); "no street twice" alone forces no loop.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useWalkChat } from "@/lib/hooks/useWalkChat";
import { loopFromText, opsFromText, routeShapeFromText } from "@/lib/walk/chat/constraints";
import type { ChatContext } from "@/lib/walk/chat/reply";

const HEAD_BACK = [
  "אני עייף רוצה לחזור לנקודת ההתחלה",
  "אפשר לחזור לנקודת ההתחלה?",
  "בא לי לחזור לנקודת ההתחלה",
  "מספיק, לחזור למקום שהתחלתי",
  "take me back to where I started",
  "finish where I started now",
];
const OWNER = "תעשה שהמסלול יחזור לאותו מקום שהתחלתי וגם שלא נחזור על אותו רחוב פעמיים";
const LOOPS = ["עכשיו אני רוצה שיהיה מעגלי", OWNER, "תעשה סיבוב", "make it a loop now", "I'm tired, make it circular", "שהמסלול יחזור לאותו מקום שהתחלתי", "the route should come back to where I started"];
const NO_REPEAT = "בלי לחזור על אותו רחוב פעמיים";

const wire = { baseline: ["A", "B"], loop: false, excludedCategories: [], excludedPlaces: [], log: [] };
const ctx = (loop = false): ChatContext => ({
  stops: [{ id: "a", name: "A", pinned: false }, { id: "b", name: "B", pinned: false }],
  amenities: [],
  position: { lat: 32, lng: 34.8 },
  plan: { sameStops: [], wire: { ...wire, loop } },
});

async function card(text: string, opts: { model?: object; loop?: boolean } = {}) {
  const doFetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => opts.model ?? {} }) as unknown as Response) as unknown as typeof fetch;
  const context = ctx(opts.loop);
  const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, freeChat: Boolean(opts.model), getContext: () => context, onAction: vi.fn(), doFetch }));
  act(() => result.current.send(text));
  await waitFor(() => expect(result.current.pending).toBe(false));
  const action = result.current.messages.at(-1)!.actions[0];
  return action?.kind === "proposal" ? action : undefined;
}

afterEach(cleanup);

describe("while walking: heading back is not a loop", () => {
  it.each(HEAD_BACK)("the words alone: %s", (text) => {
    expect(loopFromText(text, { walking: true })).toBeNull();
    expect(routeShapeFromText(text, { walking: true }).loop).toBeNull();
    expect(opsFromText(text).some((o) => o.op === "set_loop")).toBe(false);
  });
  it.each(HEAD_BACK)("the walk chat's own reading gives a head-back card: %s", async (text) => {
    expect(await card(text)).toMatchObject({ headBack: true });
  });
  it.each(HEAD_BACK)("a model that calls it a loop is not believed: %s", async (text) => {
    expect((await card(text, { model: { reply: "", proposal: { adds: [], skipStopIndexes: [], headBack: false, loop: true } } }))?.route).toBeUndefined();
  });
  it.each(LOOPS)("still a loop: %s", async (text) => {
    expect(loopFromText(text, { walking: true })).toBe(true);
    expect(opsFromText(text).some((o) => o.op === "set_loop" && o.on)).toBe(true);
    expect((await card(text))?.route).toMatchObject({ loop: true });
  });
  it("planning (not walking) still reads 'back to where I started' as a loop", () => {
    expect(loopFromText("a walk that comes back to where i started")).toBe(true);
    expect(loopFromText("לחזור למקום שהתחלתי")).toBe(true);
  });
});

describe("while walking: 'no street twice' alone forces no loop (SHOULD 5)", () => {
  it("is only a no_repeat rule", () => {
    expect(opsFromText(NO_REPEAT)).toEqual([{ op: "set_no_repeat", on: true }]);
  });
  it("re-routes the stops ahead one way", async () => {
    expect((await card(NO_REPEAT))?.route).toMatchObject({ stopIds: ["a", "b"], loop: false });
  });
  it("keeps a walk that is already a loop a loop", async () => {
    expect((await card(NO_REPEAT, { loop: true }))?.route).toMatchObject({ loop: true });
  });
  it("the owner's combined sentence still loops, with no street twice", () => {
    expect(opsFromText(OWNER)).toEqual([{ op: "set_loop", on: true }, { op: "set_no_repeat", on: true }]);
  });
});
