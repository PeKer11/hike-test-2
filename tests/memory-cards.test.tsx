/** R6-4: memory cards in both chats and on the walk's feedback card. A tap is the only write; the line says what happened. */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "eq", "delete", "maybeSingle"]) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => void) => resolve({ data: [] });
  return { createClient: () => ({ from: () => chain }) };
});

import { AssistantChat } from "@/components/assistant/AssistantChat";
import { WalkFeedbackCard } from "@/components/walk/WalkFeedbackCard";
import { useWalkChat } from "@/lib/hooks/useWalkChat";

const calls: Array<{ url: string; body: unknown }> = [];
let memoryStatus = 200;
beforeEach(() => {
  calls.length = 0;
  memoryStatus = 200;
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === "/api/memory") return new Response(JSON.stringify(memoryStatus === 200 ? { ok: true } : { code: "consent" }), { status: memoryStatus });
      if (url === "/api/consent") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ chatId: "c1", reply: "הבנתי", state: { candidates: [], params: {} }, proposedMemory: [{ kind: "fact", text: "צמחוני" }] }));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = { origin: { lat: 32.08, lng: 34.78 }, isBuilding: false, onPlacesChange: vi.fn(), onBuild: vi.fn(), onFocusPlace: vi.fn(), walkReady: false, onStart: vi.fn(), onSetOrigin: vi.fn(), lang: "he" as const };
async function say(text: string) {
  fireEvent.change(screen.getByPlaceholderText(/מה בא לכם|קפה מול הים|מה לשנות/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
  await act(async () => {});
}

describe("planner chat memory card", () => {
  it("offers, and saves only on the tap; the line says saved only after the server said so", async () => {
    render(<AssistantChat {...props} />);
    await say("אני צמחוני");
    expect(await screen.findByRole("group", { name: "לזכור לפעם הבאה?" })).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/memory")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "כן, לזכור" }));
    await screen.findByText("✓ נשמר");
    expect(calls.find((c) => c.url === "/api/memory")?.body).toEqual({ kind: "fact", text: "צמחוני" });
  });

  it("without consent it says so and offers to turn it on; nothing reads as saved", async () => {
    memoryStatus = 403;
    render(<AssistantChat {...props} />);
    await say("אני צמחוני");
    fireEvent.click(await screen.findByRole("button", { name: "כן, לזכור" }));
    await screen.findByText(/כדי לזכור צריך להפעיל/);
    expect(screen.queryByText("✓ נשמר")).toBeNull();
    expect(screen.getByRole("button", { name: "להפעיל ולזכור" })).toBeTruthy();
  });

  it("'what do you remember about me?' is answered on the device", async () => {
    render(<AssistantChat {...props} />);
    await say("מה אתה זוכר עליי?");
    expect(screen.getByText(/אפשר לראות ולמחוק הכול|אפשר לראות ולמחוק/)).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/assistant")).toBe(false);
  });
});

describe("walk chat memory card", () => {
  it("a reply with an offer adds one card; yes posts it and the line reads saved", async () => {
    const doFetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === "/api/memory") return { ok: true, status: 200, json: async () => ({ ok: true }) };
      return { ok: true, status: 200, json: async () => ({ reply: "רשמתי לפניי", proposedMemory: [{ kind: "fact", text: "צמחוני" }] }) };
    }) as unknown as typeof fetch;
    const ctx = { stops: [{ id: "a", name: "A", pinned: false }], amenities: [], position: { lat: 32, lng: 34.8 } };
    const { result } = renderHook(() => useWalkChat({ lang: "he", isSignedIn: true, freeChat: true, getContext: () => ctx, onAction: vi.fn(), doFetch }));
    act(() => result.current.send("אני צמחוני, תזכור את זה"));
    await waitFor(() => expect(result.current.messages.some((m) => m.actions.some((a) => a.kind === "memory"))).toBe(true));
    const card = result.current.messages.find((m) => m.actions.some((a) => a.kind === "memory"))!;
    act(() => void result.current.runAction(card.id, 0));
    await waitFor(() => expect(result.current.messages.find((m) => m.id === card.id)?.outcome).toBe("applied"));
    expect(calls.find((c) => c.url === "/api/memory")?.body).toEqual({ kind: "fact", text: "צמחוני" });
  });
});

describe("walk end: remember the places", () => {
  it("one tap remembers the walk's places by Google id, with no name stored", async () => {
    render(
      <WalkFeedbackCard
        lang="he"
        learnPreferences
        onDismiss={vi.fn()}
        attractions={[{ id: "google-ChIJabc", name: "מצפה ארז", coordinates: { lat: 32.5, lng: 34.9 }, category: "viewpoint", avgVisitMinutes: 10, tags: {} }]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "כן" }));
    await screen.findByText(/^נשמר:/);
    expect(calls.find((c) => c.url === "/api/memory")?.body).toEqual({ kind: "walked_batch", origin: "walk_end", places: [{ source: "google", placeRef: "ChIJabc" }] });
  });
});

describe("walk end: what is stored (review M4, S2, S3)", () => {
  const stop = (id: string, name: string, tags: Record<string, string> = {}) => ({ id, name, coordinates: { lat: 32.5, lng: 34.9 }, category: "viewpoint" as const, avgVisitMinutes: 10, tags });
  const yes = async () => {
    fireEvent.click(screen.getByRole("button", { name: "כן" }));
    await screen.findByText(/^נשמר:/);
  };
  const sent = () => calls.filter((c) => c.url === "/api/memory").map((c) => c.body);

  it("a planner stop with a Google place id is saved by that id alone: no Google name, no coordinates", async () => {
    render(<WalkFeedbackCard lang="he" learnPreferences onDismiss={vi.fn()} attractions={[stop("c1", "מצפה ארז", { source: "assistant", placeId: "ChIJxyz" })]} />);
    await yes();
    expect(sent()).toEqual([{ kind: "walked_batch", origin: "walk_end", places: [{ source: "google", placeRef: "ChIJxyz" }] }]);
    expect(JSON.stringify(sent())).not.toContain("מצפה ארז");
    expect(JSON.stringify(sent())).not.toContain("32.5");
  });

  it("a street point ('via:') is not a Google place: saved as a map point", async () => {
    render(<WalkFeedbackCard lang="he" learnPreferences onDismiss={vi.fn()} attractions={[stop("c2", "רחוב הנדיב", { source: "assistant", placeId: "via:הנדיב" })]} />);
    await yes();
    expect(sent()[0]).toMatchObject({ places: [{ source: "osm", placeRef: "32.5000,34.9000", label: "רחוב הנדיב" }] });
  });

  it("only the stops actually visited are remembered, all in one request", async () => {
    render(<WalkFeedbackCard lang="he" learnPreferences onDismiss={vi.fn()} attractions={[stop("a", "א"), stop("b", "ב"), stop("c", "בדרך")]} visitedIds={["a", "b"]} />);
    await yes();
    expect(sent()).toHaveLength(1);
    expect((sent()[0] as { places: Array<{ label: string }> }).places.map((p) => p.label)).toEqual(["א", "ב"]);
  });

  it("with no stop visited there is nothing to ask", () => {
    render(<WalkFeedbackCard lang="he" learnPreferences onDismiss={vi.fn()} attractions={[stop("c", "בדרך")]} visitedIds={[]} />);
    expect(screen.queryByTestId("remember-places")).toBeNull();
  });
});

describe("a fact that replaces another (review S4)", () => {
  const offered = { kind: "fact", text: "אוכל בשר", replaces: "צמחוני" };
  it("the planner card says what it replaces, and the tap sends it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(url === "/api/memory" ? { ok: true } : { chatId: "c1", reply: "הבנתי", state: { candidates: [], params: {} }, proposedMemory: [offered] }));
    }));
    render(<AssistantChat {...props} />);
    await say("אני אוכל בשר עכשיו");
    const card = await screen.findByRole("group", { name: "לזכור לפעם הבאה?" });
    expect(card.textContent).toContain("במקום: «צמחוני»");
    fireEvent.click(screen.getByRole("button", { name: "כן, לזכור" }));
    await screen.findByText("✓ נשמר");
    expect(calls.find((c) => c.url === "/api/memory")?.body).toEqual({ kind: "fact", text: "אוכל בשר", replaces: "צמחוני" });
  });
});

describe("walk end: a place the server skipped (re-review nit)", () => {
  it("does not read as all saved", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, skipped: 1 }))));
    render(<WalkFeedbackCard lang="he" learnPreferences onDismiss={vi.fn()} attractions={[{ id: "a", name: "א", coordinates: { lat: 32, lng: 34.8 }, category: "park", avgVisitMinutes: 10, tags: {} }]} />);
    fireEvent.click(screen.getByRole("button", { name: "כן" }));
    await screen.findByText("נשמרו רק חלק מהמקומות.");
    expect(screen.queryByText(/^נשמר:/)).toBeNull();
  });
});
