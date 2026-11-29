/**
 * P4 (docs/MEMORY-RECSYS-REDESIGN-PLAN-2026-11-29.md): a loop or "the same places" re-walks the walk's own stops,
 * read from the walker's words on the device; a kind of place the walker said no to never reaches a card.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useWalkChat } from "@/lib/hooks/useWalkChat";
import type { ProposalPreview } from "@/lib/walk/chat/proposal";
import { proposalLines } from "@/lib/walk/chat/proposal";
import type { ChatContext } from "@/lib/walk/chat/reply";

const wire = { baseline: ["Museum", "Cathedral", "Park"], loop: false, excludedCategories: [], excludedPlaces: [], log: [] };
const base: ChatContext = {
  stops: [{ id: "b", name: "Cathedral", pinned: false }],
  amenities: [],
  position: { lat: 32, lng: 34.8 },
  plan: { sameStops: [{ id: "a", name: "Museum", pinned: false }, { id: "b", name: "Cathedral", pinned: false }], wire },
};
const READY: ProposalPreview = { status: "ready", minDelta: 4, distDeltaM: 300, totalMin: 34, totalDistM: 2300, endClock: "17:40" };

function setup(answer: object, ctx: ChatContext = base, opts: { freeChat?: boolean; signedIn?: boolean } = {}) {
  const doFetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => answer }) as unknown as Response) as unknown as typeof fetch;
  const preview = vi.fn(async () => READY);
  const hook = renderHook(() =>
    useWalkChat({ lang: "en", isSignedIn: opts.signedIn ?? true, freeChat: opts.freeChat ?? true, getContext: () => ctx, onAction: vi.fn(), doFetch, previewProposal: preview as never }),
  );
  return { ...hook, doFetch, preview };
}
const settle = async (h: ReturnType<typeof setup>) => waitFor(() => expect(h.result.current.pending).toBe(false));
const last = (h: ReturnType<typeof setup>) => h.result.current.messages.at(-1)!;

afterEach(cleanup);

describe("route cards", () => {
  it("'make it circular' is a loop through the stops ahead, whatever the model said", async () => {
    const h = setup({ reply: "your message was cut" });
    act(() => h.result.current.send("אפשר שהמסלול יהיה מעגלי אני"));
    await settle(h);
    expect(last(h).text).toBe("");
    expect(last(h).actions[0]).toMatchObject({ kind: "proposal", headBack: false, adds: [], route: { stopIds: ["b"], names: ["Cathedral"], loop: true, same: false } });
    expect(h.preview).toHaveBeenCalledTimes(1);
  });

  it("'the same places' brings back the stops the walk began with (minus visited and removed)", async () => {
    const h = setup({ reply: "ok" });
    act(() => h.result.current.send("I want the same places as before, just a loop"));
    await settle(h);
    expect(last(h).actions[0]).toMatchObject({ route: { stopIds: ["a", "b"], loop: true, same: true } });
  });

  it("the model's loop flag makes a route card too, with its adds", async () => {
    const h = setup({ reply: "", proposal: { adds: [{ name: "Kiosk", coordinates: { lat: 32.001, lng: 34.8 } }], skipStopIndexes: [], headBack: false, loop: true } });
    act(() => h.result.current.send("end where I began and add a kiosk"));
    await settle(h);
    expect(last(h).actions[0]).toMatchObject({ route: { stopIds: ["b"], loop: true }, adds: [{ name: "Kiosk" }] });
  });

  it("works on the keyword chat too (no model)", async () => {
    const h = setup({}, base, { freeChat: false });
    act(() => h.result.current.send("make it circular"));
    await settle(h);
    expect(last(h).actions[0]).toMatchObject({ route: { loop: true } });
    expect(h.doFetch).not.toHaveBeenCalled();
  });

  it("sends the plan state with the message", async () => {
    const h = setup({ reply: "ok" });
    act(() => h.result.current.send("what is that building"));
    await settle(h);
    const body = JSON.parse(String((h.doFetch as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0][1].body));
    expect(body.plan).toEqual(wire);
  });

  it("the card names the loop's stops", () => {
    const lines = proposalLines({ adds: [], dropNames: [], headBack: false, route: { names: ["Museum", "Cathedral"], loop: true } }, undefined, "he");
    expect(lines.line1).toBe("מסלול מעגלי: Museum · Cathedral · חזרה להתחלה");
  });
});

describe("excluded kinds", () => {
  const noParks: ChatContext = { ...base, plan: { ...base.plan!, wire: { ...wire, excludedCategories: ["park"] } } };
  const park = { name: "Rose Garden", coordinates: { lat: 32.001, lng: 34.8 }, category: "park" };
  const cafe = { name: "Cafe Roma", coordinates: { lat: 32.002, lng: 34.8 }, category: "food" };

  it("a proposal of only an excluded kind is no card, just a short acknowledgement", async () => {
    const h = setup({ reply: "", proposal: { adds: [park], skipStopIndexes: [], headBack: false } }, noParks);
    act(() => h.result.current.send("I don't want a garden"));
    await settle(h);
    expect(last(h).actions).toEqual([]);
    expect(last(h).text).toBe("Got it, none of those.");
  });

  it("the excluded place is taken off a mixed proposal", async () => {
    const h = setup({ reply: "", proposal: { adds: [park, cafe], skipStopIndexes: [], headBack: false } }, noParks);
    act(() => h.result.current.send("swap it for something"));
    await settle(h);
    expect(last(h).actions[0]).toMatchObject({ adds: [{ name: "Cafe Roma" }] });
  });
});
