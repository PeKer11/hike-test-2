"use client";

import { useEffect, useRef } from "react";

/** The sheet animates for ~180 ms; refit once it has settled. */
export const REAIM_SETTLE_MS = 250;

/**
 * Calls `onChange` once the walk sheet has changed the visible map height (`--hud-h`, set by WalkHud on an ancestor
 * of the map). Only while `enabled` (following the walker); the callback is read fresh, so it can check "paused".
 */
export function useHudReaim(container: HTMLElement | null | undefined, enabled: boolean, onChange: () => void) {
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  });
  useEffect(() => {
    if (!container || !enabled || typeof MutationObserver === "undefined") return;
    const read = () => {
      for (let el: HTMLElement | null = container; el; el = el.parentElement) {
        const own = el.style.getPropertyValue("--hud-h").trim();
        if (own) return own;
      }
      return getComputedStyle(container).getPropertyValue("--hud-h").trim();
    };
    let last = read();
    let timer: number | undefined;
    const check = () => {
      const now = read();
      if (now === last) return;
      last = now;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => cb.current(), REAIM_SETTLE_MS);
    };
    // --hud-h is an inline style on an ancestor: watch the ones up the tree.
    const observer = new MutationObserver(check);
    for (let el: HTMLElement | null = container; el; el = el.parentElement) {
      observer.observe(el, { attributes: true, attributeFilter: ["style"] });
    }
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [container, enabled]);
}
