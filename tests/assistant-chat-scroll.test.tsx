/** R6-3: the planner chat list keeps the walker's place, is the only scroller, and survives a reload. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const queried: Array<{ table: string; eq: Array<[string, unknown]> }> = [];
let rows: Array<{ role: string; content: string }> = [];
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      const q = { table, eq: [] as Array<[string, unknown]> };
      queried.push(q);
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "delete", "maybeSingle"]) chain[m] = () => chain;
      chain.eq = (k: string, v: unknown) => {
        q.eq.push([k, v]);
        return chain;
      };
      chain.then = (resolve: (v: unknown) => void) => resolve({ data: table === "assistant_messages" ? rows : table === "assistant_chats" && q.eq.length ? { state: { candidates: [] } } : [] });
      return chain;
    },
  }),
}));

import { AssistantChat } from "@/components/assistant/AssistantChat";

let store: Map<string, string>;
let answer: (body: unknown) => void;
beforeEach(() => {
  queried.length = 0;
  rows = [];
  store = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (url !== "/api/assistant") return Promise.resolve(new Response("{}"));
      return new Promise<Response>((resolve) => {
        answer = (body) => resolve(new Response(JSON.stringify(body)));
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = {
  origin: { lat: 32.08, lng: 34.78 },
  isBuilding: false,
  onPlacesChange: vi.fn(),
  onBuild: vi.fn(),
  onFocusPlace: vi.fn(),
  walkReady: false,
  onStart: vi.fn(),
  onSetOrigin: vi.fn(),
  lang: "he" as const,
};

/** jsdom has no layout: a list 900 tall with 288 visible and a settable scrollTop. */
function geometry(list: HTMLElement) {
  let top = 0;
  Object.defineProperty(list, "scrollHeight", { configurable: true, get: () => 900 });
  Object.defineProperty(list, "clientHeight", { configurable: true, get: () => 288 });
  Object.defineProperty(list, "scrollTop", { configurable: true, get: () => top, set: (v: number) => void (top = v) });
  Object.defineProperty(list, "scrollTo", { configurable: true, value: (o: { top: number }) => void (top = o.top) });
  return { get: () => top, set: (v: number) => { top = v; fireEvent.scroll(list); } };
}

async function sendText(text: string) {
  fireEvent.change(screen.getByPlaceholderText(/הבימה/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
  await act(async () => {});
}

describe("planner chat scrolling (R6-3)", () => {
  it("a reply that arrives while the walker reads up the list does not yank it down; a pill offers the new messages", async () => {
    render(<AssistantChat {...props} />);
    const list = screen.getByTestId("assistant-messages");
    const s = geometry(list);
    await sendText("קפה ליד הים");
    expect(s.get()).toBe(900); // the walker's own message: to the bottom
    s.set(0);
    await act(async () => answer({ chatId: "c1", reply: "הנה רעיון", state: { candidates: [], params: {} } }));
    await screen.findByText("הנה רעיון");
    expect(s.get()).toBe(0);
    expect(screen.getByRole("button", { name: "הודעות חדשות" })).toBeTruthy();
  });

  it("the list is the only scroller: it holds its own swipe and tells the sheet so", () => {
    render(<AssistantChat {...props} />);
    const list = screen.getByTestId("assistant-messages");
    expect(list.hasAttribute("data-sheet-scroll")).toBe(true);
    expect(list.className).toContain("overscroll-contain");
    expect(list.className).toContain("touch-pan-y");
  });

  it("after a reload the open chat comes back, and Clear forgets it", async () => {
    store.set("traike-assistant-chat", "c1");
    rows = [{ role: "user", content: "שלום" }, { role: "assistant", content: "היי, לאן הולכים?" }];
    render(<AssistantChat {...props} onClear={vi.fn()} />);
    await screen.findByText("היי, לאן הולכים?");
    expect(queried.some((q) => q.table === "assistant_messages" && q.eq.some(([k, v]) => k === "chat_id" && v === "c1"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "ניקוי" }));
    expect(store.has("traike-assistant-chat")).toBe(false);
  });

  it("a chat that gets an id is remembered for a reload", async () => {
    render(<AssistantChat {...props} />);
    await sendText("קפה");
    await act(async () => answer({ chatId: "c9", reply: "בסדר", state: { candidates: [], params: {} } }));
    await screen.findByText("בסדר");
    expect(store.get("traike-assistant-chat")).toBe("c9");
  });
});

describe("the input stays reachable on a short phone (review M5)", () => {
  it("the box is pinned to the bottom of the screen's scroller and the list is capped at 40% of the screen", async () => {
    store.set("traike-assistant-chat", "c1");
    rows = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `הודעה ${i}` }));
    const { container } = render(<AssistantChat {...props} />);
    await screen.findByText("הודעה 29");
    expect(screen.getByTestId("assistant-messages").className).toContain("max-h-[min(40dvh,520px)]");
    const form = screen.getByPlaceholderText(/הבימה/).closest("form")!;
    expect(form.className).toContain("sticky");
    expect(form.className).toContain("bottom-0");
    // overflow-hidden would make the chat its own scroll box and the pin would do nothing.
    expect((container.firstChild as HTMLElement).className).toContain("overflow-clip");
    expect((container.firstChild as HTMLElement).className).not.toContain("overflow-hidden");
  });
});
