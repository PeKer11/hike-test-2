"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";

export type SheetState = "mini" | "peek" | "half" | "full";

/**
 * From md the sheet no longer runs edge to edge. It floats over the map with the map's own bottom strip left clear (Google's
 * logo and terms, Leaflet's credit): centred and 560px wide on a tablet, a 400px panel at the start side on a
 * desktop. WalkHud tells the map and the off-route card about it (`--hud-h`, `--hud-o`, `--hud-w`). Phones keep the bottom sheet.
 */
const FLOAT =
  "md:inset-x-0 md:bottom-8 md:mx-auto md:max-h-[calc(100%-96px)] md:w-[560px] md:max-w-[calc(100%-32px)] md:rounded-[6px] md:border-[1.5px] md:shadow-[0_8px_24px_rgba(30,20,10,0.28)] lg:inset-x-auto lg:start-4 lg:mx-0 lg:w-[400px]";

/** Share of the map section the half sheet takes. */
const HALF_SHARE = 0.45;
/** A release faster than this (px/ms) is a flick: it goes all the way in its direction. */
const FLICK = 0.8;
const MOVE_PX = 6;
const MIN_SAMPLE_MS = 8;
/** The mini bar (one deck line, the credits and the padding) when there is nothing to measure it from. */
const MINI_H = 96;

/** Mini and peek rest at their content's own height. */
const collapsed = (state: SheetState) => state === "mini" || state === "peek";

interface Drag {
  startY: number;
  startH: number;
  /** The lowest the sheet goes: the mini bar. */
  floorH: number;
  /** Peek's height; the map is sized to it while the finger holds the sheet. */
  minH: number;
  maxH: number;
  lastY: number;
  lastT: number;
  /** Where the finger is now. */
  atY: number;
  v: number;
  moved: boolean;
  /** No layout (jsdom, or a hidden page): fall back to one step per drag. */
  stepOnly: boolean;
}

/**
 * The walk's bottom sheet: one opaque surface with a drag handle. The owner (WalkHud) holds which content shows: MINI
 * (one deck line and the credits, so the map gets the screen), PEEK
 * (deck and numbers), HALF (adds Ask, End walk, "coming up") or FULL (the same, as tall as it goes). The sheet follows
 * the finger (one rAF write per frame, no React render) and on release snaps to the nearest of the four, or all the way
 * on a flick (a flick down from half or full stops at peek, so the deck is not lost by accident). Drag from the handle or the deck; from the body when it cannot scroll any further that way (native
 * non-passive touch listeners, so the browser's own scroll is not fought). Tap toggles on the handle only.
 */
export function WalkSheet({
  sheetRef,
  state,
  onState,
  onDragChange,
  label,
  deck,
  children,
}: {
  sheetRef?: Ref<HTMLDivElement>;
  state: SheetState;
  onState: (next: SheetState) => void;
  /** True while the finger holds the sheet: the owner stops resizing the map until the release. */
  onDragChange?: (dragging: boolean, collapsedH: number) => void;
  /** Accessible name of the handle. */
  label: string;
  /** The sunset deck (round 13) at the very top; the handle floats over it. */
  deck?: ReactNode;
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const frame = useRef<number | null>(null);
  const pendingH = useRef(0);
  const minHRef = useRef(0);
  const settleTimer = useRef<number | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const onStateRef = useRef(onState);
  onStateRef.current = onState;
  const onDragRef = useRef(onDragChange);
  onDragRef.current = onDragChange;

  const setRef = (node: HTMLDivElement | null) => {
    el.current = node;
    if (typeof sheetRef === "function") sheetRef(node);
    else if (sheetRef) (sheetRef as { current: HTMLDivElement | null }).current = node;
  };

  const sectionH = () => el.current?.parentElement?.clientHeight ?? 0;
  const maxHeight = () => Math.round(sectionH() * 0.88);

  const setHeight = (h: number | null, animate: boolean) => {
    const node = el.current;
    if (!node) return;
    node.style.transition = animate ? "height 180ms cubic-bezier(.2,.8,.2,1)" : "none";
    if (h === null) {
      node.style.height = "";
      node.style.maxHeight = "";
    } else {
      node.style.height = `${Math.round(h)}px`;
      node.style.maxHeight = `${maxHeight()}px`;
    }
  };

  /** Where an expanded sheet rests, or null (content height) when there is no layout to measure. */
  const restHeight = (forState: SheetState): number | null => {
    const sec = sectionH();
    if (!sec || collapsed(forState)) return null;
    if (forState === "full") return maxHeight();
    return Math.min(Math.max(Math.round(sec * HALF_SHARE), minHRef.current), maxHeight());
  };

  // A state change from outside a drag (a tap, the off-route card): collapsed is content height, expanded its resting height.
  useLayoutEffect(() => {
    if (drag.current || settleTimer.current !== null) return;
    if (collapsed(state)) {
      setHeight(null, false);
      const node = el.current;
      if (state === "peek" && node && node.offsetHeight > 0) minHRef.current = node.offsetHeight;
    } else setHeight(restHeight(state), false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // The URL bar or a rotation changes the section: measure the resting height again.
  useEffect(() => {
    const refit = () => {
      if (drag.current || collapsed(stateRef.current)) return;
      const h = restHeight(stateRef.current);
      if (h !== null) setHeight(h, false);
    };
    window.addEventListener("resize", refit);
    window.visualViewport?.addEventListener("resize", refit);
    return () => {
      window.removeEventListener("resize", refit);
      window.visualViewport?.removeEventListener("resize", refit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    },
    [],
  );

  /** How tall the mini bar will be: measured while it is up, else its 44px line plus the credits and the padding. */
  const miniHeight = (shown: number) => {
    if (stateRef.current === "mini" && shown > 0) return shown;
    const credits = body.current?.querySelector<HTMLElement>('[data-testid="map-credits"]')?.offsetHeight ?? 0;
    return credits > 0 ? 44 + credits + 22 : MINI_H;
  };

  const begin = (y: number) => {
    const node = el.current;
    if (!node) return;
    if (settleTimer.current !== null) {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    const startH = node.offsetHeight;
    if (stateRef.current === "peek" && startH > 0) minHRef.current = startH;
    const maxH = maxHeight();
    const minH = minHRef.current || Math.round(sectionH() * 0.25);
    const floorH = Math.min(miniHeight(startH), minH);
    drag.current = { startY: y, startH, floorH, minH, maxH, lastY: y, atY: y, lastT: performance.now(), v: 0, moved: false, stepOnly: !(maxH > minH) };
  };

  const move = (y: number) => {
    const d = drag.current;
    if (!d) return;
    const dy = y - d.startY;
    d.atY = y;
    if (!d.moved) {
      if (Math.abs(dy) < MOVE_PX) return;
      d.moved = true;
      if (d.stepOnly) return;
      onDragRef.current?.(true, stateRef.current === "mini" ? d.floorH : d.minH);
      if (el.current) el.current.style.transition = "none";
    }
    if (d.stepOnly) return;
    const now = performance.now();
    const dt = now - d.lastT;
    // A drag taken over from the content starts and first moves in the same instant: over so short a time any step
    // looks like a flick, so speed is read only across a real stretch of time.
    if (dt >= MIN_SAMPLE_MS) {
      d.v = 0.6 * ((y - d.lastY) / dt) + 0.4 * d.v;
      d.lastY = y;
      d.lastT = now;
    }
    const h = Math.min(Math.max(d.startH - dy, d.floorH), d.maxH);
    pendingH.current = h;
    if (frame.current === null) {
      frame.current = -1;
      const id = requestAnimationFrame(() => {
        frame.current = null;
        setHeight(pendingH.current, false);
      });
      if (frame.current === -1) frame.current = id;
    }
  };

  const end = (y: number | null) => {
    const d = drag.current;
    drag.current = null;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    if (!d) return;
    const dy = y === null ? d.atY - d.startY : y - d.startY;
    if (!d.moved && Math.abs(dy) < MOVE_PX) return; // a tap: the handle's click handles it
    dragged.current = true;
    const cur = stateRef.current;
    if (d.stepOnly) {
      if (y === null) return;
      if (dy < 0) onStateRef.current(cur === "mini" ? "peek" : cur === "peek" ? "half" : "full");
      else onStateRef.current(cur === "full" ? "half" : cur === "half" ? "peek" : "mini");
      return;
    }
    const h = Math.min(Math.max(d.startH - dy, d.floorH), d.maxH);
    const flickDown = d.v > FLICK;
    const flickUp = d.v < -FLICK;
    const finish = (after: () => void) => {
      settleTimer.current = window.setTimeout(() => {
        settleTimer.current = null;
        after();
        onDragRef.current?.(false, d.minH);
      }, 200);
    };
    const halfH = Math.min(Math.max(Math.round(sectionH() * HALF_SHARE), d.minH), d.maxH);
    const rests: [SheetState, number][] = [["mini", d.floorH], ["peek", d.minH], ["half", halfH], ["full", d.maxH]];
    const [target, final] = flickDown ? rests[collapsed(cur) ? 0 : 1] : flickUp ? rests[3] : rests.reduce((best, next) => (Math.abs(next[1] - h) <= Math.abs(best[1] - h) ? next : best));
    setHeight(final, true);
    if (collapsed(target)) {
      finish(() => {
        setHeight(null, false);
        onStateRef.current(target);
      });
      return;
    }
    finish(() => {
      if (el.current) el.current.style.transition = "";
    });
    if (cur !== target) onStateRef.current(target);
  };

  // Drag from the content: down only from the top of its scroll, up only from the bottom of it while the sheet can
  // still grow, and never from a nested scroller.
  useEffect(() => {
    const node = body.current;
    if (!node) return;
    let startY: number | null = null;
    let claimed = false;
    const onStart = (e: TouchEvent) => {
      claimed = false;
      startY = null;
      if (e.touches.length !== 1) return;
      if ((e.target as Element | null)?.closest?.("[data-sheet-scroll]")) return;
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const y = e.touches[0].clientY;
      if (!claimed) {
        const dy = y - startY;
        if (dy === 0) return;
        const grows = stateRef.current !== "full" && (el.current?.offsetHeight ?? 0) < maxHeight() - 1;
        const ours = dy > 0 ? node.scrollTop <= 0 : grows && node.scrollHeight - node.clientHeight - node.scrollTop < 1;
        if (!ours || !e.cancelable) {
          startY = null; // the browser scrolls
          return;
        }
        claimed = true;
        begin(startY);
      }
      e.preventDefault();
      move(y);
    };
    const onEnd = (e: TouchEvent) => {
      if (claimed) end(e.changedTouches[0]?.clientY ?? null);
      claimed = false;
      startY = null;
    };
    node.addEventListener("touchstart", onStart, { passive: true });
    node.addEventListener("touchmove", onMove, { passive: false });
    node.addEventListener("touchend", onEnd);
    node.addEventListener("touchcancel", onEnd);
    return () => {
      node.removeEventListener("touchstart", onStart);
      node.removeEventListener("touchmove", onMove);
      node.removeEventListener("touchend", onEnd);
      node.removeEventListener("touchcancel", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tap = () => onState(state === "mini" ? "peek" : state === "peek" ? "half" : state === "half" ? "peek" : "half");

  return (
    <div
      ref={setRef}
      data-testid="walk-hud"
      data-sheet={state}
      className={`${FLOAT} pointer-events-auto absolute inset-x-0 bottom-0 flex ${state === "half" ? "max-h-[45%]" : state === "full" ? "max-h-[88%]" : "max-h-[62%]"} flex-col overflow-hidden rounded-t-[6px] border-t-[1.5px] border-[var(--tk-lip)] bg-paper shadow-[0_-6px_18px_rgba(30,20,10,0.16)] dark:shadow-[0_-8px_30px_rgba(0,0,0,0.5)]`}
    >
      {/* The header (deck + handle) never scrolls, so the handle is always on screen. */}
      <div
        data-testid="walk-sheet-header"
        className={`relative flex-none touch-none px-4 ${deck ? "" : "pt-1"}`}
        onPointerDown={(e) => {
          dragged.current = false;
          begin(e.clientY);
        }}
        onPointerMove={(e) => {
          // Held only once it is a drag: a capture from the first touch sends a tap's click to the header, past the handle
          // button. Held by the header, which stays: the deck's own text can be replaced in the middle of a drag.
          if (drag.current && Math.abs(e.clientY - drag.current.startY) >= MOVE_PX && !e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId);
            } catch {
              // A pointer that is already gone cannot be captured.
            }
          }
          move(e.clientY);
        }}
        onPointerUp={(e) => end(e.clientY)}
        onPointerCancel={() => end(null)}
        // A tap anywhere on the header (the handle's own click arrives here too) opens or closes the sheet.
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          tap();
        }}
      >
        {deck}
        <button
          type="button"
          aria-label={label}
          className={`mx-auto flex h-7 w-full shrink-0 items-center justify-center ${deck ? "absolute inset-x-0 top-0 z-10" : ""}`}
        >
          <span aria-hidden className={`h-1.5 w-12 rounded-full ${deck ? "bg-[rgba(255,247,236,0.85)]" : "bg-charcoal/40"}`} />
        </button>
      </div>
      <div ref={body} data-testid="walk-sheet-body" className="flex min-h-0 flex-1 touch-pan-y flex-col gap-2 overflow-y-auto overscroll-contain px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-2">
        {children}
      </div>
    </div>
  );
}
