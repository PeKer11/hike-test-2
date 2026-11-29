"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";

export type SheetState = "peek" | "half" | "full";

/**
 * From md the sheet no longer runs edge to edge. It floats over the map with the map's own bottom strip left clear (Google's
 * logo and terms, Leaflet's credit): centred and 560px wide on a tablet, a 400px panel at the start side on a
 * desktop. WalkHud tells the map and the off-route card about it (`--hud-h`, `--hud-o`, `--hud-w`). Phones keep the bottom sheet.
 */
const FLOAT =
  "md:inset-x-0 md:bottom-8 md:mx-auto md:max-h-[calc(100%-96px)] md:w-[560px] md:max-w-[calc(100%-32px)] md:rounded-[6px] md:border-[1.5px] md:shadow-[0_8px_24px_rgba(30,20,10,0.28)] lg:inset-x-auto lg:start-4 lg:mx-0 lg:w-[400px]";

const FRAC_KEY = "traike.walkSheetFrac";
/** Within this many px of the collapsed height (or of the top), a release snaps there. */
const SNAP_PX = 36;
/** A release faster than this (px/ms) is a flick: it goes all the way in its direction. */
const FLICK = 0.8;
const MOVE_PX = 6;

function readFrac(): number | null {
  try {
    const v = Number(localStorage.getItem(FRAC_KEY));
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : null;
  } catch {
    return null;
  }
}
function writeFrac(v: number) {
  try {
    localStorage.setItem(FRAC_KEY, v.toFixed(3));
  } catch {}
}

interface Drag {
  startY: number;
  startH: number;
  minH: number;
  maxH: number;
  lastY: number;
  lastT: number;
  v: number;
  moved: boolean;
  /** No layout (jsdom, or a hidden page): fall back to one step per drag. */
  stepOnly: boolean;
}

/**
 * The walk's bottom sheet: one opaque surface with a drag handle. The owner (WalkHud) holds which content shows: PEEK
 * (deck and numbers), HALF (adds Ask, End walk, "coming up") or FULL (the chat open). The height is free: the sheet follows
 * the finger (one rAF write per frame, no React render), and on release it keeps exactly that height, snapping only near
 * the collapsed height or the top, or all the way on a flick. The chosen height is remembered as a share of the map
 * section. Drag from the handle or the deck; from the body only when its content is at the top and the finger moves
 * down (native non-passive touch listeners, so the browser's own scroll is not fought). Tap toggles on the handle only.
 */
export function WalkSheet({
  sheetRef,
  state,
  onState,
  onDragChange,
  label,
  deck,
  chatMode = false,
  children,
}: {
  sheetRef?: Ref<HTMLDivElement>;
  /** The chat is open: a taller sheet whose body does not scroll (the chat list inside it is the one scroller). */
  chatMode?: boolean;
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

  /** The remembered height for an expanded sheet, or null (content height, as before). */
  const savedHeight = (forState: SheetState): number | null => {
    const sec = sectionH();
    const frac = readFrac();
    if (!sec || frac === null) return null;
    let h = Math.min(Math.max(frac * sec, minHRef.current), maxHeight());
    if (forState === "full") h = Math.max(h, Math.min(sec * 0.6, maxHeight()));
    return h;
  };

  // A state change from outside a drag (a tap, Ask, the off-route card): collapsed is content height, expanded uses the remembered height.
  useLayoutEffect(() => {
    if (drag.current || settleTimer.current !== null) return;
    if (state === "peek") {
      setHeight(null, false);
      const node = el.current;
      if (node && node.offsetHeight > 0) minHRef.current = node.offsetHeight;
    } else setHeight(savedHeight(state), false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // The URL bar or a rotation changes the section: clamp the remembered height again.
  useEffect(() => {
    const refit = () => {
      if (drag.current || stateRef.current === "peek") return;
      const h = savedHeight(stateRef.current);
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
    drag.current = { startY: y, startH, minH, maxH, lastY: y, lastT: performance.now(), v: 0, moved: false, stepOnly: !(maxH > minH) };
  };

  const move = (y: number) => {
    const d = drag.current;
    if (!d) return;
    const dy = y - d.startY;
    if (!d.moved) {
      if (Math.abs(dy) < MOVE_PX) return;
      d.moved = true;
      if (d.stepOnly) return;
      onDragRef.current?.(true, d.minH);
      if (el.current) el.current.style.transition = "none";
    }
    if (d.stepOnly) return;
    const now = performance.now();
    const dt = now - d.lastT;
    if (dt > 0) d.v = 0.6 * ((y - d.lastY) / dt) + 0.4 * d.v;
    d.lastY = y;
    d.lastT = now;
    const h = Math.min(Math.max(d.startH - dy, d.minH), d.maxH);
    if (stateRef.current === "peek" && h > d.minH + 8) onStateRef.current("half");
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
    const dy = y === null ? d.lastY - d.startY : y - d.startY;
    if (!d.moved && Math.abs(dy) < MOVE_PX) return; // a tap: the handle's click handles it
    dragged.current = true;
    const cur = stateRef.current;
    if (d.stepOnly) {
      if (y === null) return;
      if (dy < 0) onStateRef.current(cur === "peek" ? "half" : "full");
      else onStateRef.current(cur === "full" ? "half" : "peek");
      return;
    }
    const h = Math.min(Math.max(d.startH - dy, d.minH), d.maxH);
    const flickDown = d.v > FLICK;
    const flickUp = d.v < -FLICK;
    const finish = (after: () => void) => {
      settleTimer.current = window.setTimeout(() => {
        settleTimer.current = null;
        after();
        onDragRef.current?.(false, d.minH);
      }, 200);
    };
    if (flickDown || (!flickUp && h <= d.minH + SNAP_PX)) {
      setHeight(d.minH, true);
      finish(() => {
        setHeight(null, false);
        onStateRef.current("peek");
      });
      return;
    }
    const final = flickUp || h >= d.maxH - SNAP_PX ? d.maxH : h;
    const sec = sectionH();
    if (sec > 0) writeFrac(final / sec);
    if (cur === "peek") onStateRef.current("half");
    setHeight(final, true);
    finish(() => {
      if (el.current) el.current.style.transition = "";
    });
  };

  // Pull the sheet down from its content: only at the top of the scroll, only downward, never from a nested scroller.
  useEffect(() => {
    const node = body.current;
    if (!node) return;
    let startY: number | null = null;
    let claimed = false;
    const onStart = (e: TouchEvent) => {
      claimed = false;
      startY = null;
      if (e.touches.length !== 1 || node.scrollTop > 0) return;
      if ((e.target as Element | null)?.closest?.("[data-sheet-scroll]")) return;
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const y = e.touches[0].clientY;
      if (!claimed) {
        const dy = y - startY;
        if (dy === 0) return;
        if (dy < 0 || node.scrollTop > 0 || !e.cancelable) {
          startY = null; // an upward swipe or a scrolled list: the browser scrolls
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

  const tap = () => onState(state === "peek" ? "half" : state === "half" ? "peek" : "half");

  return (
    <div
      ref={setRef}
      data-testid="walk-hud"
      data-sheet={state}
      className={`${FLOAT} pointer-events-auto absolute inset-x-0 bottom-0 flex ${state === "half" ? "max-h-[45%]" : chatMode ? "max-h-[88dvh]" : "max-h-[62%]"} flex-col overflow-hidden rounded-t-[6px] border-t-[1.5px] border-[var(--tk-lip)] bg-paper shadow-[0_-6px_18px_rgba(30,20,10,0.16)] dark:shadow-[0_-8px_30px_rgba(0,0,0,0.5)]`}
    >
      {/* The header (deck + handle) never scrolls: an open chat scrolls the body, so the handle is always on screen. */}
      <div
        data-testid="walk-sheet-header"
        className={`relative flex-none touch-none px-4 ${deck ? "" : "pt-1"}`}
        onPointerDown={(e) => {
          dragged.current = false;
          begin(e.clientY);
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {
            // A pointer that is already gone cannot be captured; the drag simply does not start.
          }
        }}
        onPointerMove={(e) => move(e.clientY)}
        onPointerUp={(e) => end(e.clientY)}
        onPointerCancel={() => end(null)}
      >
        {deck}
        <button
          type="button"
          aria-label={label}
          onClick={() => {
            if (dragged.current) {
              dragged.current = false;
              return;
            }
            tap();
          }}
          className={`mx-auto flex h-7 w-full shrink-0 items-center justify-center ${deck ? "absolute inset-x-0 top-0 z-10" : ""}`}
        >
          <span aria-hidden className={`h-1 w-9 rounded-full ${deck ? "bg-[rgba(255,247,236,0.5)]" : "bg-charcoal/25"}`} />
        </button>
      </div>
      <div ref={body} data-testid="walk-sheet-body" className={`flex min-h-0 flex-1 flex-col gap-2 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 ${chatMode ? "overflow-hidden" : "touch-pan-y overflow-y-auto overscroll-contain"}`}>
        {children}
      </div>
    </div>
  );
}
