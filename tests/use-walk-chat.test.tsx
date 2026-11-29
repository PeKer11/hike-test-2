import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_CHAT_LLM_PER_WALK, useWalkChat } from "@/lib/hooks/useWalkChat";
import type { ChatContext } from "@/lib/walk/chat/reply";

const ctx: ChatContext = {
  stops: [{ id: "a", name: "Old Port", pinned: false }, { id: "b", name: "Carmel Market", pinned: false }],
  amenities: [],
  position: { lat: 32, lng: 34.8 },
};

function setup(doFetch: typeof fetch, over: { isSignedIn?: boolean } = {}) {
  const onAction = vi.fn();
  const hook = renderHook(() =>
    useWalkChat({ lang: "en", isSignedIn: over.isSignedIn ?? true, getContext: () => ctx, onAction, doFetch }),
  );
  return { ...hook, onAction };
}
const reply = (status: number, body: unknown) =>
  vi.fn(async () => ({ ok: status < 400, status, json: async () => body }) as unknown as Response) as unknown as typeof fetch;
const last = (r: { current: { messages: { text: string }[] } }) => r.current.messages.at(-1)?.text ?? "";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useWalkChat", () => {
  it("answers a keyword command on the device without a fetch", () => {
    const doFetch = reply(200, {});
    const { result } = setup(doFetch);
    act(() => result.current.send("make it shorter"));
    expect(doFetch).not.toHaveBeenCalled();
    expect(last(result)).toContain("Which stop");
  });

  it("runs an action once and then uses it up", () => {
    const { result, onAction } = setup(reply(200, {}));
    act(() => result.current.send("shorter"));
    const msg = result.current.messages.at(-1)!;
    act(() => result.current.runAction(msg.id, 1));
    act(() => result.current.runAction(msg.id, 1));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0][0]).toMatchObject({ kind: "drop", stopId: "b" });
    expect(result.current.messages.at(-1)!.used).toBe(true);
  });

  it("never fetches for an anonymous walker and points to sign-in", () => {
    const doFetch = reply(200, {});
    const { result } = setup(doFetch, { isSignedIn: false });
    act(() => result.current.send("what is that building"));
    expect(doFetch).not.toHaveBeenCalled();
    expect(last(result)).toContain("Sign in for free-form questions.");
  });

  it("sends the free-form question and resolves the model's intent into a reply", async () => {
    const doFetch = reply(200, { intent: "skip", amenity: null, stopIndex: 1 });
    const { result } = setup(doFetch);
    act(() => result.current.send("what is that building"));
    expect(last(result)).toBe("Thinking…");
    // One stop to skip is a proposal card naming it.
    await waitFor(() => expect(result.current.messages.at(-1)?.actions[0]).toMatchObject({ kind: "proposal", dropNames: ["Carmel Market"] }));
    const body = JSON.parse((vi.mocked(doFetch).mock.calls[0][1] as { body: string }).body);
    expect(body).toEqual({ text: "what is that building", stops: ["Old Port", "Carmel Market"], lang: "en" });
    expect(result.current.pending).toBe(false);
  });

  it("offers to send a sentence nothing understood to the planner chat, with the walker's own words", async () => {
    const { result, onAction } = setup(reply(200, { intent: "unknown", amenity: null, stopIndex: null }));
    act(() => result.current.send("I want a quiet walk by the sea instead"));
    await waitFor(() => expect(last(result)).toContain("Send it to Traike"));
    const msg = result.current.messages.at(-1)!;
    expect(msg.actions).toEqual([{ kind: "ask-planner", text: "I want a quiet walk by the sea instead", label: "Send to Traike" }]);
    act(() => result.current.runAction(msg.id, 0));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ kind: "ask-planner", text: "I want a quiet walk by the sea instead" }));
  });

  it("a provider failure (503) says the assistant is down, in Hebrew, and never offers the planner", async () => {
    const onAction = vi.fn();
    const doFetch = reply(503, { code: "llm_unavailable" });
    const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, getContext: () => ctx, onAction, doFetch }));
    act(() => result.current.send("ספר לי על המבנה הזה"));
    await waitFor(() => expect(last(result)).toContain("העוזר לא זמין כרגע"));
    expect(result.current.messages.at(-1)!.actions).toEqual([]);
    expect(last(result)).not.toContain("טרייק");
  });

  it("free chat: a provider failure (502) answers from the keywords when it can, with no second model call", async () => {
    const doFetch = reply(502, { code: "llm_unavailable" });
    const { result } = renderHook(() => useWalkChat({ lang: "en", isSignedIn: true, freeChat: true, getContext: () => ctx, onAction: vi.fn(), doFetch }));
    act(() => result.current.send("make it shorter"));
    await waitFor(() => expect(last(result)).toContain("Which stop"));
    expect(vi.mocked(doFetch).mock.calls.map((c) => c[0])).toEqual(["/api/walk-assistant"]);
  });

  it("free chat: a provider failure on a sentence the keywords do not know shows the Hebrew down line, no planner handoff, no walk-chat call", async () => {
    const doFetch = reply(502, { code: "llm_unavailable" });
    const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, freeChat: true, getContext: () => ctx, onAction: vi.fn(), doFetch }));
    act(() => result.current.send("ספר לי על המבנה הזה"));
    await waitFor(() => expect(last(result)).toContain("העוזר לא זמין כרגע"));
    expect(result.current.messages.at(-1)!.actions).toEqual([]);
    expect(vi.mocked(doFetch).mock.calls.map((c) => c[0])).toEqual(["/api/walk-assistant"]);
  });

  it("makes no fetch for question 16 and shows the cap message", async () => {
    const doFetch = reply(200, { intent: "unknown", amenity: null, stopIndex: null });
    const { result } = setup(doFetch);
    for (let i = 0; i < MAX_CHAT_LLM_PER_WALK; i++) {
      act(() => result.current.send(`what is thing ${i}`));
      await waitFor(() => expect(result.current.pending).toBe(false));
    }
    expect(doFetch).toHaveBeenCalledTimes(15);
    act(() => result.current.send("what is thing 15"));
    expect(doFetch).toHaveBeenCalledTimes(15);
    expect(last(result)).toContain("15 questions");
  });

  it("shows a reply for a 401, a budget 429, a plain 429, a failed fetch and a timeout", async () => {
    const cases: [typeof fetch, string][] = [
      [reply(401, { code: "signin" }), "Sign in"],
      [reply(429, { code: "budget" }), "resting for today"],
      [reply(429, {}), "Too many questions"],
      [vi.fn(async () => { throw new TypeError("network"); }) as unknown as typeof fetch, "couldn't reach"],
    ];
    for (const [doFetch, expected] of cases) {
      const { result } = setup(doFetch);
      act(() => result.current.send("what is that"));
      await waitFor(() => expect(last(result).toLowerCase()).toContain(expected.toLowerCase()));
      expect(result.current.pending).toBe(false);
      cleanup();
    }

    vi.useFakeTimers({ shouldAdvanceTime: true });
    const hang = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) =>
          init?.signal?.addEventListener("abort", () => rej(new DOMException("a", "AbortError"))),
        ),
    ) as unknown as typeof fetch;
    const { result } = setup(hang);
    act(() => result.current.send("what is that"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(last(result)).toContain("took too long");
    expect(result.current.pending).toBe(false);
  });

  it("keeps the last 200 messages and reset clears the count", () => {
    const { result } = setup(reply(200, {}));
    for (let i = 0; i < 101; i++) act(() => result.current.send("shorter"));
    expect(result.current.messages).toHaveLength(200);
    act(() => result.current.reset());
    expect(result.current.messages).toHaveLength(0);
    expect(result.current.llmUsed).toBe(0);
  });

  it("keeps a long conversation (R6-3): 30 lines stay 30", () => {
    const { result } = setup(reply(200, {}));
    for (let i = 0; i < 15; i += 1) act(() => result.current.send("make it shorter"));
    expect(result.current.messages).toHaveLength(30);
  });

  it("a reload mid-walk brings the conversation back, and End walk (reset) forgets it (R6-3)", () => {
    sessionStorage.clear();
    const deps = { lang: "en" as const, isSignedIn: true, getContext: () => ctx, onAction: vi.fn(), doFetch: reply(200, {}), walkKey: "w1" };
    const first = renderHook(() => useWalkChat(deps));
    act(() => first.result.current.send("make it shorter"));
    expect(first.result.current.messages).toHaveLength(2);
    first.unmount();
    const again = renderHook(() => useWalkChat(deps));
    expect(again.result.current.messages.map((m) => m.text)).toEqual(first.result.current.messages.map((m) => m.text));
    act(() => again.result.current.reset());
    expect(sessionStorage.getItem("traike-walk-chat:w1")).toBeNull();
    again.unmount();
    const fresh = renderHook(() => useWalkChat(deps));
    expect(fresh.result.current.messages).toHaveLength(0);
  });
});

describe("a memory card is its own thing (review S1 and reload nit)", () => {
  const free = () =>
    vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ reply: "", proposal: { adds: [], skipStopIndexes: [0], headBack: false } }) })
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({ reply: "רשמתי", proposedMemory: [{ kind: "fact", text: "צמחוני" }] }) }) as unknown as typeof fetch;

  it("does not stale an open proposal card", async () => {
    const doFetch = free();
    const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, freeChat: true, getContext: () => ctx, onAction: vi.fn(), doFetch }));
    act(() => result.current.send("what is there to cut"));
    await waitFor(() => expect(result.current.pending).toBe(false));
    act(() => result.current.send("אני צמחוני אגב"));
    await waitFor(() => expect(result.current.messages.some((m) => m.actions.some((a) => a.kind === "memory"))).toBe(true));
    const proposal = result.current.messages.find((m) => m.actions.some((a) => a.kind === "proposal"))!;
    expect(proposal.superseded).toBeFalsy();
    expect(proposal.used).toBe(false);
  });

  it("whose save was in flight at a reload can be tapped again: no dots for ever, no invented result", () => {
    const memory = { kind: "memory", memory: { kind: "fact", text: "צמחוני" }, label: "כן" };
    sessionStorage.setItem("traike-walk-chat:w1", JSON.stringify([{ id: 1, role: "app", text: "", actions: [memory], used: true, outcome: "pending" }]));
    const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, getContext: () => ctx, onAction: vi.fn(), walkKey: "w1" }));
    expect(result.current.messages[0]).toMatchObject({ used: false });
    expect(result.current.messages[0].outcome).toBeUndefined();
    expect(result.current.messages[0].superseded).toBeFalsy();
    sessionStorage.clear();
  });
});
