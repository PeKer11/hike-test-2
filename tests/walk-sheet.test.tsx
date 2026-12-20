import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WalkChatBox } from "@/components/walk/WalkChatBox";
import { WalkHud } from "@/components/walk/WalkHud";
import type { WalkChat } from "@/lib/hooks/useWalkChat";
import { WalkStatsBar, type WalkStatsData } from "@/components/walk/WalkStatsBar";

const stats: WalkStatsData = {
  kmh: 4.6,
  speedState: "moving",
  plannedPaceMinPerKm: 13,
  timeToFinishMin: 117,
  elapsedMin: 30,
  overBudget: false,
  distanceToFinishKm: 3.8,
  walkedM: 1000,
  remainingM: 3800,
  allowedMin: 150,
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function chatWith(over: Partial<WalkChat> = {}): WalkChat {
  return { messages: [], pending: false, llmUsed: 0, send: vi.fn(), openTick: 0, open: vi.fn(), openWith: vi.fn(), runAction: vi.fn(), decline: vi.fn(), repair: vi.fn(), approveOver: vi.fn(), retryPreview: vi.fn(), settle: vi.fn(), reset: vi.fn(), propose: vi.fn(), ...over };
}
const withChat = (chat: WalkChat) => (
  <WalkHud
    alert={null}
    stats={stats}
    nextStop={{ name: "Bauhaus Center", minutes: 6 }}
    half={<p>half content</p>}
    openTick={chat.openTick}
    onDetails={vi.fn()}
    onEndWalk={vi.fn()}
    chat={(c) => <WalkChatBox chat={chat} lang="en" open={c.open} onOpenChange={c.setOpen} fill={c.fill} draft={c.draft} />}
  />
);
const sheetState = () => screen.getByTestId("walk-hud").getAttribute("data-sheet");
const handle = () => screen.getByRole("button", { name: "Expand or collapse" });
const drag = (el: Element, from: number, to: number) => {
  fireEvent.pointerDown(el, { clientY: from });
  fireEvent.pointerUp(el, { clientY: to });
};

/** What a real Back does: the browser is on the older entry first, and only then says so. */
const pressBack = () =>
  act(() => {
    window.history.replaceState(null, "");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
const back = () => screen.getByRole("button", { name: "Back to map" });

// The chat is full screen or closed; the sheet keeps its own state under it.
describe("the three sheet states", () => {
  it("opens the chat over the whole screen from Ask, and Back to map closes it", () => {
    render(withChat(chatWith()));
    fireEvent.click(handle());
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(screen.getByTestId("walk-chat"))).toBe(true);
    expect(screen.getByTestId("walk-hud").contains(dialog)).toBe(false);
    expect(sheetState()).toBe("half");
    fireEvent.click(back());
    expect(screen.queryByTestId("walk-chat")).toBeNull();
    expect(sheetState()).toBe("half");
  });

  it("the phone's Back closes the chat, and what was typed is still there next time", () => {
    render(withChat(chatWith()));
    fireEvent.click(handle());
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "is there shade" } });
    pressBack();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("is there shade");
  });

  it("an empty chat offers quick commands, with the input pinned under them", () => {
    const chat = chatWith();
    render(withChat(chat));
    fireEvent.click(handle());
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(screen.getByTestId("walk-chat").lastElementChild!.tagName).toBe("FORM");
    fireEvent.click(screen.getByRole("button", { name: "Water" }));
    expect(chat.send).toHaveBeenCalledWith("Water");
  });

  it("drags up one step at a time: peek, half, full; and down the same way", () => {
    render(withChat(chatWith()));
    drag(handle(), 400, 330);
    expect(sheetState()).toBe("half");
    drag(handle(), 400, 330);
    expect(sheetState()).toBe("full");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "End walk" })).toBeTruthy();
    drag(handle(), 300, 380);
    expect(sheetState()).toBe("half");
    drag(handle(), 300, 380);
    expect(sheetState()).toBe("peek");
  });

  it("a tap on the handle toggles peek and half, and steps full back to half", () => {
    render(withChat(chatWith()));
    expect(sheetState()).toBe("peek");
    fireEvent.click(handle());
    expect(sheetState()).toBe("half");
    fireEvent.click(handle());
    expect(sheetState()).toBe("peek");
    drag(handle(), 400, 330);
    drag(handle(), 400, 330);
    fireEvent.click(handle()); // the click that follows a drag is not a tap
    fireEvent.click(handle());
    expect(sheetState()).toBe("half");
  });

  it("opens the chat when asked from outside (openTick), even from peek", () => {
    const view = render(withChat(chatWith()));
    expect(sheetState()).toBe("peek");
    view.rerender(withChat(chatWith({ openTick: 1 })));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("does not reopen the chat on its own when the sheet comes back up after an earlier open", () => {
    render(withChat(chatWith({ openTick: 1 })));
    expect(sheetState()).toBe("peek");
    fireEvent.click(handle());
    expect(sheetState()).toBe("half");
    expect(screen.queryByTestId("walk-chat")).toBeNull();
  });

  it("leaves the sheet at peek when an app message arrives", () => {
    const view = render(withChat(chatWith()));
    const messages = [{ id: 1, role: "app" as const, text: "Found a cafe", actions: [], used: false }];
    view.rerender(withChat(chatWith({ messages })));
    expect(sheetState()).toBe("peek");
    expect(screen.queryByTestId("walk-chat")).toBeNull();
  });

  it("drags from anywhere on the deck, not only the handle", () => {
    render(withChat(chatWith()));
    const deck = screen.getByTestId("walk-turn-deck");
    drag(deck, 400, 330);
    expect(sheetState()).toBe("half");
    drag(deck, 300, 380);
    expect(sheetState()).toBe("peek");
  });

  it("a cancelled touch drag leaves nothing behind: the next pointer up is not a drag", () => {
    render(withChat(chatWith()));
    const deck = screen.getByTestId("walk-turn-deck");
    fireEvent.pointerDown(deck, { clientY: 400 });
    fireEvent.pointerCancel(deck);
    fireEvent.pointerUp(deck, { clientY: 300 });
    expect(sheetState()).toBe("peek");
  });

  it("holds the pointer for the drag and does not let the browser scroll the header", () => {
    render(withChat(chatWith()));
    const header = screen.getByTestId("walk-sheet-header");
    expect(header.className.split(/\s+/)).toContain("touch-none");
    const capture = vi.fn();
    (header as unknown as { setPointerCapture: typeof capture }).setPointerCapture = capture;
    fireEvent.pointerDown(header, { clientY: 400, pointerId: 7 });
    // A tap is not captured, so its click still reaches the handle button.
    expect(capture).not.toHaveBeenCalled();
    fireEvent.pointerMove(header, { clientY: 380, pointerId: 7 });
    expect(capture).toHaveBeenCalledWith(7);
  });

  it("peek shows the deck, the numbers, the ask capsule, the quick row and the credits (round 58 review 2: the quick row is in the default snap)", () => {
    render(withChat(chatWith()));
    expect(sheetState()).toBe("peek");
    expect(screen.getByRole("button", { name: "End walk" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy(); // one ask capsule in every snap (round 58)
    expect(screen.getByTestId("walk-turn-deck")).toBeTruthy();
    expect(screen.getByRole("progressbar")).toBeTruthy();
    expect(screen.getByTestId("map-credits")).toBeTruthy();
    fireEvent.click(handle());
    expect(screen.getByRole("button", { name: "End walk" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy();
  });

  it("caps the sheet by state: peek at 62%, half at 45%, full at 88% of the walk section", () => {
    render(withChat(chatWith()));
    const cap = () => screen.getByTestId("walk-hud").className.split(/\s+/).filter((c) => /^max-h-\[\d+(%|dvh)\]$/.test(c));
    expect(cap()).toEqual(["max-h-[62%]"]);
    fireEvent.click(handle());
    expect(cap()).toEqual(["max-h-[45%]"]);
    drag(handle(), 400, 330);
    expect(cap()).toEqual(["max-h-[88%]"]);
  });

  it("opens Details from the Details button in half, not from another tap on the handle", () => {
    const onDetails = vi.fn();
    render(<WalkHud alert={null} stats={stats} half={<p>half content</p>} onDetails={onDetails} onEndWalk={vi.fn()} />);
    fireEvent.click(handle());
    expect(onDetails).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(onDetails).toHaveBeenCalledTimes(1);
  });
});

describe("the walk sheet", () => {
  it("shows the half content after one tap on the handle", () => {
    render(<WalkHud alert={null} stats={stats} half={<p>half content</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(screen.queryByText("half content")).toBeNull();
    fireEvent.click(handle());
    expect(screen.getByText("half content")).toBeTruthy();
  });

  it("keeps the handle and the deck in a header that never scrolls; only the body scrolls", () => {
    render(<WalkHud alert={null} stats={stats} nextStop={{ name: "Bauhaus Center", minutes: 6 }} half={<p>half content</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    const header = screen.getByTestId("walk-sheet-header");
    const body = screen.getByTestId("walk-sheet-body");
    expect(header.contains(handle())).toBe(true);
    expect(header.contains(screen.getByTestId("walk-turn-deck"))).toBe(true);
    expect(header.className.split(/\s+/)).toContain("flex-none");
    expect(header.closest(".overflow-y-auto")).toBeNull();
    expect(body.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-0", "flex-1", "overflow-y-auto"]));
    expect(screen.getByTestId("walk-hud").className.split(/\s+/)).not.toContain("overflow-y-auto");
  });

  it("drags up to half and back down to peek", () => {
    render(<WalkHud alert={null} stats={stats} half={<p>half content</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    drag(handle(), 400, 340);
    fireEvent.click(handle()); // the click that follows a drag is not a tap
    expect(screen.getByText("half content")).toBeTruthy();
    drag(handle(), 340, 400);
    fireEvent.click(handle());
    expect(screen.queryByText("half content")).toBeNull();
  });

  it("needs a second tap within 5 s to end the walk", () => {
    const onEnd = vi.fn();
    render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={onEnd} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand or collapse" }));
    fireEvent.click(screen.getByRole("button", { name: "End walk" }));
    expect(onEnd).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "End walk?" })).toBeTruthy();
    act(() => void vi.advanceTimersByTime(5100));
    expect(screen.getByRole("button", { name: "End walk" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "End walk" }));
    fireEvent.click(screen.getByRole("button", { name: "End walk?" }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("shows the next stop, three numbers, ONE progress bar, and the over-plan line only when over", () => {
    const { rerender } = render(
      <WalkHud alert={null} stats={stats} nextStop={{ name: "Bauhaus Center", minutes: 6 }} onDetails={vi.fn()} onEndWalk={vi.fn()} />,
    );
    expect(screen.getByTestId("walk-next-stop").textContent).toContain("Bauhaus Center");
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    expect(screen.queryByText(/over plan/)).toBeNull();
    rerender(<WalkHud alert={null} stats={{ ...stats, overBudget: true, timeToFinishMin: 140 }} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(screen.getByText("+20 min over plan")).toBeTruthy();
  });

  it("puts the minutes to the next stop and its arrival time on the sunset deck", () => {
    vi.setSystemTime(new Date(2026, 10, 21, 18, 30, 0));
    render(<WalkHud alert={null} stats={stats} nextStop={{ name: "Carmel Market", minutes: 6 }} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    const deck = screen.getByTestId("walk-turn-deck");
    expect(deck.textContent).toContain("6");
    expect(deck.textContent).toContain("min");
    expect(deck.textContent).toContain("Carmel Market");
    expect(deck.textContent).toContain("18:36");
  });

  it("keeps a deck without the big number when the distance to the next stop is not known", () => {
    render(<WalkHud alert={null} stats={stats} nextStop={{ name: "Carmel Market", minutes: null }} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(screen.getByTestId("walk-next-stop").textContent).toContain("Carmel Market");
    expect(screen.getByTestId("walk-turn-deck").textContent).not.toMatch(/\d\d:\d\d/);
  });

  it("floats the Traike mark and the stop chip over the map, with the finish time", () => {
    vi.setSystemTime(new Date(2026, 10, 21, 18, 0, 0));
    render(<WalkHud alert={null} stats={{ ...stats, timeToFinishMin: 80 }} stopProgress={{ index: 2, total: 4 }} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(screen.getByText("Traike")).toBeTruthy();
    expect(screen.getByTestId("walk-stop-chip").textContent).toBe("Stop 2 of 4ends 19:20");
  });

  it("draws the Traike mark as a logo, not a control: no button, no hit area, one drawing", () => {
    render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    const logo = screen.getByTestId("walk-logo");
    expect(logo.textContent).toBe("Traike");
    expect(logo.className).toContain("pointer-events-none");
    expect(logo.className).not.toContain("tk-paper-tag");
    expect(logo.closest("button, a")).toBeNull();
    // The same app-icon art as every header (next/image serves it as /_next/image?url=%2Ftraike-icon.png).
    expect(decodeURIComponent(logo.querySelector("img")!.getAttribute("src") ?? "")).toContain("/traike-icon.png");
  });

  it("leads End walk with the stop square", () => {
    render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand or collapse" }));
    expect(screen.getByRole("button", { name: "End walk" }).querySelector("svg")).not.toBeNull();
  });

  it("speaks the stop chip in Hebrew and hides it when there are no stops", () => {
    const { rerender } = render(<WalkHud alert={null} stats={stats} lang="he" stopProgress={{ index: 1, total: 3 }} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(screen.getByTestId("walk-stop-chip").textContent).toContain("תחנה 1 מתוך 3");
    rerender(<WalkHud alert={null} stats={stats} lang="he" stopProgress={null} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(screen.queryByTestId("walk-stop-chip")).toBeNull();
  });

  it("speaks Hebrew when asked", () => {
    render(<WalkHud alert={null} stats={stats} lang="he" nextStop={{ name: "שוק הכרמל", minutes: 4 }} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "הרחבה או כיווץ" }));
    expect(screen.getByRole("button", { name: "סיום הליכה" })).toBeTruthy();
    expect(screen.getByText(/התחנה הבאה/)).toBeTruthy();
  });
});

// Tablet and desktop (feedback round 2026-11-22, item 8): from md the sheet floats over the map instead of owning its bottom edge.
describe("the walk sheet on a tablet and a desktop", () => {
  const original = window.matchMedia;
  // jsdom has no layout: give the sheet a size so "ends above the sheet" is a number to compare.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400);
  });
  afterEach(() => {
    window.matchMedia = original;
    vi.restoreAllMocks();
  });

  /** A matchMedia that says yes to every `(min-width: N px)` query up to `width`. */
  function viewport(width: number) {
    window.matchMedia = ((query: string) => {
      const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity);
      return { matches: width >= min, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null } as unknown as MediaQueryList;
    }) as typeof window.matchMedia;
  }
  const hudHost = () => screen.getByTestId("walk-hud").parentElement!.parentElement as HTMLElement;

  it("keeps the phone bottom sheet classes and adds the floating ones behind md and lg", () => {
    render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    const cls = screen.getByTestId("walk-hud").className;
    // The phone sheet is still edge to edge at the bottom.
    for (const c of ["inset-x-0", "bottom-0", "rounded-t-[6px]", "border-t-[1.5px]"]) expect(cls.split(/\s+/)).toContain(c);
    // Tablet: centred, 560px. Desktop: a 400px panel at the start side. Both leave the map's own bottom strip free.
    for (const c of ["md:w-[560px]", "md:mx-auto", "md:bottom-8", "lg:start-4", "lg:w-[400px]"]) expect(cls.split(/\s+/)).toContain(c);
  });

  it("a phone: the map ends above the sheet", () => {
    viewport(390);
    render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(hudHost().style.getPropertyValue("--hud-h")).toBe("300px");
    expect(hudHost().style.getPropertyValue("--hud-o")).toBe("");
    expect(hudHost().style.getPropertyValue("--hud-w")).toBe("");
  });

  it("a tablet: the map keeps its whole height and the off-route card clears the sheet from above", () => {
    viewport(768);
    render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(hudHost().style.getPropertyValue("--hud-h")).toBe("0px");
    expect(hudHost().style.getPropertyValue("--hud-o")).toBe("340px");
    expect(hudHost().style.getPropertyValue("--hud-w")).toBe("");
  });

  it("a desktop: the map keeps its whole height and the off-route card clears the panel from the side", () => {
    viewport(1280);
    render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(hudHost().style.getPropertyValue("--hud-h")).toBe("0px");
    expect(hudHost().style.getPropertyValue("--hud-o")).toBe("0px");
    expect(hudHost().style.getPropertyValue("--hud-w")).toBe("432px");
  });
});

describe("the speed dot", () => {
  const dot = (c: HTMLElement) => c.querySelector(".r58-dot");
  it("is grey, not red, when the walker has stopped", () => {
    const { container } = render(<WalkStatsBar stats={{ ...stats, speedState: "paused", kmh: 0 }} lang="en" />);
    expect(dot(container)).not.toBeNull();
    expect(dot(container)!.className).not.toContain("bad");
    expect(dot(container)!.className).toContain("paused");
  });
  it("is still red when walking far slower than the plan", () => {
    const { container } = render(<WalkStatsBar stats={{ ...stats, speedState: "moving", kmh: 2, plannedPaceMinPerKm: 12 }} lang="en" />);
    expect(dot(container)!.className).toContain("bad");
  });
});

describe("a direction offer", () => {
  it("steps a half sheet down to peek so the whole card is on screen", () => {
    const view = render(<WalkHud alert={null} stats={stats} half={<p>half content</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    fireEvent.click(handle());
    expect(sheetState()).toBe("half");
    view.rerender(<WalkHud alert={null} stats={stats} half={<p>half content</p>} sheet={<p>pick a direction</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(sheetState()).toBe("peek");
    expect(screen.getByText("pick a direction")).toBeTruthy();
  });

  it("does the same when the off-route card goes up over the map", () => {
    const view = render(<WalkHud alert={null} stats={stats} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    fireEvent.click(handle());
    expect(sheetState()).toBe("half");
    view.rerender(<WalkHud alert={null} stats={stats} center={<p>off route</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    expect(sheetState()).toBe("peek");
  });
});

// The sheet follows the finger and rests at peek, half or full.
describe("the walk sheet: drag and snap", () => {
  let now = 0;
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    // The map section is 1000px tall; the collapsed sheet measures 200px.
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.style.height ? parseFloat(this.style.height) : 200;
    });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const sheet = () => screen.getByTestId("walk-hud");
  const header = () => screen.getByTestId("walk-sheet-header");
  const slowDrag = (ys: number[]) => {
    fireEvent.pointerDown(header(), { clientY: ys[0] });
    for (const y of ys.slice(1)) {
      now += 500;
      fireEvent.pointerMove(header(), { clientY: y });
    }
    now += 50;
    fireEvent.pointerUp(header(), { clientY: ys[ys.length - 1] });
  };
  const hud = () => <WalkHud alert={null} stats={stats} half={<p>half content</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />;

  it("follows the finger during the drag; the rest of the content comes when the finger lifts", () => {
    render(hud());
    fireEvent.pointerDown(header(), { clientY: 800 });
    now += 50;
    fireEvent.pointerMove(header(), { clientY: 700 });
    expect(sheet().style.height).toBe("300px");
    expect(sheetState()).toBe("peek");
    now += 50;
    fireEvent.pointerMove(header(), { clientY: 500 });
    expect(sheet().style.height).toBe("500px");
  });

  it("released in between, it rests at the nearest of half and full", () => {
    render(hud());
    slowDrag([800, 700, 600, 550]);
    act(() => void vi.advanceTimersByTime(250));
    expect(sheet().style.height).toBe("450px");
    expect(sheetState()).toBe("half");
    slowDrag([800, 700, 600, 500]);
    act(() => void vi.advanceTimersByTime(250));
    expect(sheet().style.height).toBe("880px");
    expect(sheetState()).toBe("full");
  });

  it("never goes past the top (88% of the section)", () => {
    render(hud());
    slowDrag([900, 500, 100, 0]);
    act(() => void vi.advanceTimersByTime(250));
    expect(sheet().style.height).toBe("880px");
  });

  it("snaps back to collapsed when released near the collapsed height", () => {
    render(hud());
    slowDrag([800, 790, 780]);
    act(() => void vi.advanceTimersByTime(250));
    expect(sheetState()).toBe("peek");
    expect(sheet().style.height).toBe("");
  });

  it("a fast flick down collapses even from high up", () => {
    render(hud());
    slowDrag([800, 600, 550]);
    act(() => void vi.advanceTimersByTime(250));
    expect(sheetState()).toBe("half");
    fireEvent.pointerDown(header(), { clientY: 300 });
    now += 16;
    fireEvent.pointerMove(header(), { clientY: 340 });
    now += 16;
    fireEvent.pointerMove(header(), { clientY: 400 });
    fireEvent.pointerUp(header(), { clientY: 400 });
    act(() => void vi.advanceTimersByTime(250));
    expect(sheetState()).toBe("peek");
  });

  it("does not resize the map on every move: --hud-h is set once at the start and once after the release", () => {
    render(hud());
    const host = sheet().parentElement!.parentElement as HTMLElement;
    const set = vi.spyOn(host.style, "setProperty");
    fireEvent.pointerDown(header(), { clientY: 800 });
    for (const y of [780, 740, 700, 660, 620]) {
      now += 16;
      fireEvent.pointerMove(header(), { clientY: y });
    }
    const during = set.mock.calls.filter(([name]) => name === "--hud-h");
    expect(during).toEqual([["--hud-h", "200px"]]);
    now += 200;
    fireEvent.pointerUp(header(), { clientY: 620 });
    act(() => void vi.advanceTimersByTime(250));
    expect(set.mock.calls.filter(([name]) => name === "--hud-h").length).toBe(2);
  });

  it("a tap opens at half of the section", () => {
    render(hud());
    fireEvent.click(handle());
    expect(sheet().style.height).toBe("450px");
  });

  it("a tap anywhere on the deck toggles, as the handle does", () => {
    render(<WalkHud alert={null} stats={stats} nextStop={{ name: "Bauhaus Center", minutes: 6 }} half={<p>half content</p>} onDetails={vi.fn()} onEndWalk={vi.fn()} />);
    fireEvent.click(screen.getByTestId("walk-turn-deck"));
    expect(sheetState()).toBe("half");
    fireEvent.click(handle());
    expect(sheetState()).toBe("peek");
  });

  const touch = (type: string, y: number) => {
    const e = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
    Object.defineProperty(e, "touches", { value: type === "touchend" ? [] : [{ clientY: y }] });
    Object.defineProperty(e, "changedTouches", { value: [{ clientY: y }] });
    act(() => void screen.getByTestId("walk-sheet-body").dispatchEvent(e));
    return e;
  };

  it("pulls the sheet down from its content only when the content is at the top", () => {
    render(hud());
    fireEvent.click(handle());
    const body = screen.getByTestId("walk-sheet-body");
    body.scrollTop = 50;
    touch("touchstart", 300);
    now += 50;
    const ignored = touch("touchmove", 400);
    expect(ignored.defaultPrevented).toBe(false);
    touch("touchend", 400);
    expect(sheet().style.height).toBe("450px");

    body.scrollTop = 0;
    touch("touchstart", 300);
    now += 50;
    const claimed = touch("touchmove", 310);
    expect(claimed.defaultPrevented).toBe(true);
    now += 50;
    touch("touchmove", 400);
    expect(sheet().style.height).toBe("350px");
  });

  it("drags the sheet up from its content when there is nothing left to scroll", () => {
    render(hud());
    touch("touchstart", 700);
    now += 500;
    const claimed = touch("touchmove", 690);
    expect(claimed.defaultPrevented).toBe(true);
    now += 500;
    touch("touchmove", 480);
    touch("touchend", 480);
    act(() => void vi.advanceTimersByTime(250));
    expect(sheetState()).toBe("half");
  });
});
