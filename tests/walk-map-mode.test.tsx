// The walk's mini bar and map mode, the four map buttons, the saved layer choices and the stroller helpers.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MapGlyphs } from "@/components/map/MapGlyphs";
import { AppShell } from "@/components/shell/AppShell";
import { WalkHud } from "@/components/walk/WalkHud";
import { useBrowserFullscreen } from "@/lib/hooks/useBrowserFullscreen";
import { loadLayer, saveLayer } from "@/lib/map/layer-prefs";
import { accessSource } from "@/lib/walk/access-words";
import { forgetAccessFacts } from "@/lib/walk/forget-access";

vi.mock("@/components/planner/PlannerFrame", async () => {
  return {
    PlannerFrame: ({ bridge, bottomBar }: { bridge: { publish: (patch: object) => void }; bottomBar: boolean }) => {
      return (
        <button type="button" data-testid="frame" data-bottom-bar={String(bottomBar)} onClick={() => bridge.publish({ walkLive: true, mapFull: true })}>
          full
        </button>
      );
    },
  };
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("view=walk"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/shell/TabBar", () => ({ TabBar: ({ deskOnly }: { deskOnly?: boolean }) => <nav data-testid="tabs" data-desk-only={deskOnly ? "1" : undefined} /> }));
vi.mock("@/components/shell/Rail", () => ({ Rail: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sheetState = () => screen.getByTestId("walk-hud").getAttribute("data-sheet");
const header = () => screen.getByTestId("walk-sheet-header");
const drag = (from: number, to: number) => {
  fireEvent.pointerDown(header(), { clientY: from });
  fireEvent.pointerUp(header(), { clientY: to });
};
const chat = ({ open }: { open: boolean }) => (open ? <p>chat body</p> : <button type="button">pill</button>);
const stats = { kmh: 4, speedState: "moving" as const, plannedPaceMinPerKm: 13, timeToFinishMin: 40, elapsedMin: 1, overBudget: false, distanceToFinishKm: 2, walkedM: 1, remainingM: 2, allowedMin: 90 };
const hud = (extra: object = {}) => <WalkHud lang="he" alert={null} stats={stats} chat={chat} nextStop={{ name: "Park", minutes: 4 }} onDetails={() => {}} onEndWalk={() => {}} {...extra} />;

describe("the mini bar", () => {
  it("a drag down from peek leaves one line, the chat glyph and the credits; a tap brings peek back", () => {
    render(hud());
    drag(100, 300);
    expect(sheetState()).toBe("mini");
    expect(screen.getByTestId("walk-turn-deck").getAttribute("data-variant")).toBe("compact");
    expect(screen.getByTestId("map-credits")).toBeTruthy();
    expect(screen.queryByTestId("walk-ask-bar")).toBeNull();
    expect(screen.queryByTestId("walk-logo")).toBeNull();
    expect(screen.queryByText(/ק"מ לסיום|ק״מ לסיום|מרחק שנותר/)).toBeNull();
    fireEvent.pointerDown(screen.getByTestId("walk-next-stop"), { clientY: 500 });
    fireEvent.pointerUp(screen.getByTestId("walk-next-stop"), { clientY: 500 });
    fireEvent.click(screen.getByTestId("walk-next-stop"));
    expect(sheetState()).toBe("peek");
  });

  it("the chat glyph opens the chat without opening the sheet", () => {
    render(hud());
    drag(100, 300);
    fireEvent.click(screen.getByTestId("walk-mini-ask"));
    expect(screen.getByTestId("walk-chat-screen")).toBeTruthy();
    expect(sheetState()).toBe("mini");
  });

  it("map mode from outside is the mini bar, and the sheet tells its owner when it leaves", () => {
    const onMapFull = vi.fn();
    const view = render(hud({ mapFull: true, onMapFull }));
    expect(sheetState()).toBe("mini");
    drag(300, 100);
    expect(onMapFull).toHaveBeenCalledWith(false);
    view.rerender(hud({ mapFull: false, onMapFull }));
    expect(sheetState()).toBe("peek");
  });

  it("a direction offer lifts the mini bar; the off-route card does not", () => {
    const view = render(hud());
    drag(100, 300);
    view.rerender(hud({ center: <p>off route</p> }));
    expect(sheetState()).toBe("mini");
    view.rerender(hud({ sheet: <p>directions</p> }));
    expect(sheetState()).toBe("peek");
  });
});

describe("flick speed", () => {
  it("a small slow drag whose first two samples share an instant is not a flick", () => {
    vi.useFakeTimers();
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => (cb(0), 1));
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
    const section = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(1000);
    render(hud());
    fireEvent.pointerDown(header(), { clientY: 800 });
    now += 0.1;
    fireEvent.pointerMove(header(), { clientY: 780 });
    now += 60;
    fireEvent.pointerMove(header(), { clientY: 770 });
    fireEvent.pointerUp(header(), { clientY: 770 });
    act(() => void vi.advanceTimersByTime(250));
    expect(sheetState()).not.toBe("full");
    height.mockRestore();
    section.mockRestore();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
});

describe("map mode around the sheet", () => {
  it("takes the tab bar away and gives the planner its room", async () => {
    render(<AppShell greetingName={null} suggestedPace={null} suggestedCategories={null} />);
    expect(screen.getByTestId("tabs")).toBeTruthy();
    fireEvent.click(screen.getByTestId("frame"));
    // Round 58: the bar stays mounted for the desktop pill, and is hidden on phones (`deskOnly`).
    expect(screen.getByTestId("tabs").getAttribute("data-desk-only")).toBe("1");
    expect(screen.getByTestId("frame").getAttribute("data-bottom-bar")).toBe("false");
  });

  it("has four map buttons in a walk, with the full map among them and no star", () => {
    const onMapFull = vi.fn();
    const { container } = render(<MapGlyphs showFollow following onFollow={vi.fn()} onFitRoute={vi.fn()} onLayers={vi.fn()} onMapFull={onMapFull} lang="he" />);
    expect(screen.getAllByRole("button")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "מה יש סביבי" })).toBeNull();
    const full = screen.getByRole("button", { name: "מפה מלאה" });
    expect(full.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(full);
    expect(onMapFull).toHaveBeenCalledWith(true);
    // The whole-route glyph has no frame corners.
    expect(container.innerHTML).not.toContain("M4 9V6a2 2 0 0 1 2-2h3");
  });

  it("asks the browser for full screen only on enter(), and leaving it ends map mode", () => {
    let element: Element | null = null;
    const request = vi.fn(async () => void (element = document.documentElement));
    const exit = vi.fn(async () => void (element = null));
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, get: () => true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => element });
    Object.assign(document.documentElement, { requestFullscreen: request });
    Object.assign(document, { exitFullscreen: exit });
    const left = vi.fn();
    const hook = renderHook(({ on }) => useBrowserFullscreen(on, left), { initialProps: { on: false } });
    hook.rerender({ on: true }); // a drag turns map mode on: no request
    expect(request).not.toHaveBeenCalled();
    hook.result.current();
    expect(request).toHaveBeenCalledTimes(1);
    element = null;
    document.dispatchEvent(new Event("fullscreenchange"));
    expect(left).toHaveBeenCalledTimes(1);
    hook.result.current();
    hook.rerender({ on: false });
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe("the saved layer choices", () => {
  const store = (values: Record<string, string>) => vi.stubGlobal("localStorage", { getItem: (k: string) => values[k] ?? null, setItem: (k: string, v: string) => void (values[k] = v) });

  it("rated is on by default, \"all\" off; the old switch counts for the rated layer until a new choice is made", () => {
    store({});
    expect([loadLayer("all"), loadLayer("rated")]).toEqual([false, true]);
    store({ "traike.topRated.v1": "off" });
    expect([loadLayer("all"), loadLayer("rated")]).toEqual([false, false]);
    saveLayer("rated", true);
    expect(loadLayer("rated")).toBe(true);
  });
});

describe("where stroller mode came from", () => {
  it("is memory only when this chat never said it and a remembered fact does", () => {
    expect(accessSource("stroller", ["a walk please"], ["יש לנו עגלה"])).toBe("memory");
    expect(accessSource("stroller", ["with a stroller"], ["יש לנו עגלה"])).toBe("words");
    expect(accessSource("stroller", ["a walk please"], [])).toBe("words");
  });

  it("forgetting deletes only the facts that name it, and says when one stayed", async () => {
    const calls: string[] = [];
    let ok = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (!init) return new Response(JSON.stringify([{ id: "a", text: "walks with a stroller" }, { id: "b", text: "likes shade" }]));
      calls.push(url);
      return new Response(null, { status: ok ? 204 : 500 });
    }));
    expect(await forgetAccessFacts("stroller")).toBe(true);
    expect(calls).toEqual(["/api/standing-facts?id=a"]);
    ok = false;
    expect(await forgetAccessFacts("stroller")).toBe(false);
  });
});
