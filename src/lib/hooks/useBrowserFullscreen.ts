"use client";

import { useEffect, useRef } from "react";

/**
 * The browser's own full screen on top of map mode, where there is one (Android; iPhone Safari has none for a page, so
 * map mode there is CSS only). `enter` must be called from a tap. Leaving the browser's full screen (its Back) calls
 * `onLeft`; `on` going false leaves it.
 */
export function useBrowserFullscreen(on: boolean, onLeft: () => void) {
  const ours = useRef(false);
  const left = useRef(onLeft);
  left.current = onLeft;

  useEffect(() => {
    const changed = () => {
      if (!ours.current || document.fullscreenElement) return;
      ours.current = false;
      left.current();
    };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  useEffect(() => {
    if (on || !ours.current) return;
    ours.current = false;
    if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => undefined);
  }, [on]);

  return function enter() {
    const root = document.documentElement;
    if (!document.fullscreenEnabled || document.fullscreenElement || !root.requestFullscreen) return;
    ours.current = true;
    void root.requestFullscreen({ navigationUI: "hide" })?.catch(() => {
      ours.current = false;
    });
  };
}
