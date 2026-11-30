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

describe("the chat box: the composer never covers the messages", () => {
  const thirty = () => Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `הודעה ${i}` }));

  it("holds the list and the composer, with nothing pinned over the list and no screen-height cap", async () => {
    store.set("traike-assistant-chat", "c1");
    rows = thirty();
    const { container } = render(<AssistantChat {...props} />);
    await screen.findByText("הודעה 29");
    const box = screen.getByTestId("assistant-chat-box");
    const list = screen.getByTestId("assistant-messages");
    const form = screen.getByPlaceholderText(/הבימה/).closest("form")!;
    expect(box.contains(list)).toBe(true);
    expect(box.contains(form)).toBe(true);
    expect(list.contains(form)).toBe(false);
    expect(form.className).not.toContain("sticky");
    expect(list.className).not.toContain("max-h-");
    expect((container.firstChild as HTMLElement).className).not.toContain("overflow-hidden");
  });

  it("theme chips show only in an empty chat, inside the list", async () => {
    render(<AssistantChat {...props} />);
    const chip = () => screen.queryByRole("button", { name: "הליכה משלי" });
    expect(screen.getByTestId("assistant-messages").contains(chip())).toBe(true);
    await sendText("קפה");
    await act(async () => answer({ chatId: "c1", reply: "בסדר", state: { candidates: [], params: {} } }));
    await screen.findByText("בסדר");
    expect(chip()).toBeNull();
  });

  it("the composer is one line, in a row with Send", () => {
    render(<AssistantChat {...props} />);
    const input = screen.getByPlaceholderText(/הבימה/);
    expect(input.getAttribute("rows")).toBe("1");
    expect(input.parentElement!.contains(screen.getByRole("button", { name: "שליחה" }))).toBe(true);
  });

  it("a reply taller than the list opens at its first line, and stays there", async () => {
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: this.hasAttribute("data-last-message") ? 400 : 100 } as DOMRect;
    });
    const view = render(<AssistantChat {...props} />);
    const s = geometry(screen.getByTestId("assistant-messages"));
    await sendText("קפה");
    await act(async () => answer({ chatId: "c1", reply: "תשובה ארוכה", state: { candidates: [], params: {} } }));
    await screen.findByText("תשובה ארוכה");
    expect(s.get()).toBe(900 + 300);
    view.rerender(<AssistantChat {...props} walkReady />);
    expect(s.get()).toBe(900 + 300);
    height.mockRestore();
    rect.mockRestore();
  });

  it("Start walk is scrolled into view only when the walker is at the bottom", async () => {
    store.set("traike-assistant-chat", "c1");
    rows = thirty();
    const view = render(<AssistantChat {...props} />);
    await screen.findByText("הודעה 29");
    const s = geometry(screen.getByTestId("assistant-messages"));
    s.set(0);
    view.rerender(<AssistantChat {...props} walkReady />);
    expect(s.get()).toBe(0);
    view.rerender(<AssistantChat {...props} />);
    s.set(612);
    view.rerender(<AssistantChat {...props} walkReady />);
    expect(s.get()).toBe(900);
  });
});

describe("the page follows once a scroll inside the box stops", () => {
  function layout(boxBottom: number) {
    render(
      <div data-testid="page" style={{ overflowY: "auto" }}>
        <AssistantChat {...props} />
      </div>,
    );
    const page = screen.getByTestId("page");
    const box = screen.getByTestId("assistant-chat-box");
    const scrollBy = vi.fn();
    Object.defineProperty(page, "scrollHeight", { configurable: true, get: () => 900 });
    Object.defineProperty(page, "clientHeight", { configurable: true, get: () => 500 });
    Object.defineProperty(page, "scrollBy", { configurable: true, value: scrollBy });
    page.getBoundingClientRect = () => ({ bottom: 600 }) as DOMRect;
    box.getBoundingClientRect = () => ({ bottom: boxBottom }) as DOMRect;
    return { box, scrollBy };
  }
  const swipe = (box: HTMLElement, distance: number) => {
    fireEvent.touchStart(box, { touches: [{ clientY: 300 }] });
    if (distance) fireEvent.touchMove(box, { touches: [{ clientY: 300 - distance }] });
    fireEvent.touchEnd(box);
  };
  afterEach(() => void vi.useRealTimers());

  it("scrolls down by the hidden part after the swipe has stopped, not before", () => {
    const { box, scrollBy } = layout(720);
    vi.useFakeTimers();
    swipe(box, 80);
    vi.advanceTimersByTime(150);
    fireEvent.scroll(screen.getByTestId("assistant-messages")); // momentum restarts the wait
    vi.advanceTimersByTime(150);
    expect(scrollBy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 120, behavior: "smooth" });
  });

  it("a tap does not move the page", () => {
    const { box, scrollBy } = layout(720);
    vi.useFakeTimers();
    swipe(box, 0);
    vi.advanceTimersByTime(500);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("never scrolls up when the whole box is already on screen", () => {
    const { box, scrollBy } = layout(580);
    vi.useFakeTimers();
    swipe(box, 80);
    vi.advanceTimersByTime(500);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
