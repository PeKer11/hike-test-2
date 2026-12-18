import { readFileSync } from "node:fs";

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
  // The plan screen shows only the latest answer; the scrolling conversation is the full-screen chat.
  fullScreen: true,
  onFullScreenChange: vi.fn(),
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
  fireEvent.change(screen.getByPlaceholderText(/מה בא לכם|קפה מול הים|מה לשנות/), { target: { value: text } });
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

  it("the list scrolls by itself, tells the sheet so, and lets the page carry on at its ends", () => {
    render(<AssistantChat {...props} />);
    const list = screen.getByTestId("assistant-messages");
    expect(list.hasAttribute("data-sheet-scroll")).toBe(true);
    expect(list.className).not.toContain("overscroll-contain");
    expect(list.innerHTML).not.toContain("min-h-[calc(100%+1px)]");
    expect(list.className).toContain("touch-pan-y");
  });

  it("after a reload the open chat comes back, and Clear forgets it", async () => {
    store.set("traike-assistant-chat", "c1");
    rows = [{ role: "user", content: "שלום" }, { role: "assistant", content: "היי, לאן הולכים?" }];
    render(<AssistantChat {...props} onClear={vi.fn()} />);
    await screen.findByText("היי, לאן הולכים?");
    expect(queried.some((q) => q.table === "assistant_messages" && q.eq.some(([k, v]) => k === "chat_id" && v === "c1"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "עוד אפשרויות" }));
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
    const form = screen.getByPlaceholderText(/מה בא לכם|קפה מול הים|מה לשנות/).closest("form")!;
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

  it("the empty chat's cards sit at the end of the list, by an auto margin that leaves overflow scrollable", () => {
    render(<AssistantChat {...props} fullScreen onFullScreenChange={vi.fn()} />);
    const cards = screen.getByTestId("assistant-themes");
    const column = cards.parentElement!;
    expect(cards.classList.contains("mt-auto")).toBe(true);
    expect(column.lastElementChild).toBe(cards);
    for (const name of ["flex", "flex-col", "min-h-full"]) expect(column.classList.contains(name)).toBe(true);
    expect(column.className).not.toContain("justify-end");
  });

  it("the composer is one line, in a row with Send", () => {
    render(<AssistantChat {...props} />);
    const input = screen.getByPlaceholderText(/מה בא לכם|קפה מול הים|מה לשנות/);
    expect(input.getAttribute("rows")).toBe("1");
    expect(input.closest("div:not(.contents)")!.contains(screen.getByRole("button", { name: "שליחה" }))).toBe(true);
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

describe("swipes at the chat's ends move the page", () => {
  it("a swipe and the scroll after it never move the page by script", () => {
    vi.useFakeTimers();
    render(
      <div data-testid="page" style={{ overflowY: "auto" }}>
        <AssistantChat {...props} />
      </div>,
    );
    const page = screen.getByTestId("page");
    const scrollBy = vi.fn();
    Object.defineProperty(page, "scrollHeight", { configurable: true, get: () => 900 });
    Object.defineProperty(page, "clientHeight", { configurable: true, get: () => 500 });
    Object.defineProperty(page, "scrollBy", { configurable: true, value: scrollBy });
    page.getBoundingClientRect = () => ({ bottom: 600 }) as DOMRect;
    const box = screen.getByTestId("assistant-chat-box");
    box.getBoundingClientRect = () => ({ bottom: 720 }) as DOMRect;
    fireEvent.touchStart(box, { touches: [{ clientY: 300 }] });
    fireEvent.touchMove(box, { touches: [{ clientY: 220 }] });
    fireEvent.touchEnd(box);
    fireEvent.scroll(screen.getByTestId("assistant-messages"));
    vi.advanceTimersByTime(1000);
    expect(scrollBy).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("the box is not a scroller and holds no swipe back from the page", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const rules = css.split("\n").filter((line) => /^\s*(@media[^{]*\{\s*)?\.tk-chat-box[\s:{]/.test(line));
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.join("\n")).not.toMatch(/overscroll|overflow|::after/);
  });
});
