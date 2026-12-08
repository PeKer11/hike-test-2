import { useSyncExternalStore } from "react";

/**
 * Google calls `window.gm_authFailure` when it rejects the browser key (an address the key does not allow, such as a
 * random preview URL, or a key that was blocked). Just before that it replaces every method of every `google.maps`
 * class with a no-op, so the next Google call from our code throws (a Line's setPath: "reading 'setAt'") and the map
 * screen falls to its error screen. Once this fires, or Google's error box shows up in the page, the map switches to the
 * Leaflet map instead.
 */
let rejected = false;
const listeners = new Set<() => void>();

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

function reject(): void {
  if (rejected) return;
  rejected = true;
  listeners.forEach((l) => l());
}

/** Google's own "Oops! Something went wrong" box. Some failures (a spent daily quota, for one) show it without calling gm_authFailure. */
const ERROR_BOX = ".gm-err-container";

function watchErrorBox(): void {
  if (typeof MutationObserver === "undefined") return;
  const seen = (n: Node) => n instanceof Element && (n.matches(ERROR_BOX) || n.querySelector(ERROR_BOX) !== null);
  const observer = new MutationObserver((records) => {
    if (records.some((r) => Array.from(r.addedNodes).some(seen))) {
      observer.disconnect();
      reject();
    }
  });
  const start = () => observer.observe(document.body, { childList: true, subtree: true });
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}

/** Installs the handler once; keeps any handler that was there before. Must run before the Maps script loads. */
export function watchGoogleKey(): void {
  if (typeof window === "undefined" || (window.gm_authFailure as { traike?: boolean } | undefined)?.traike) return;
  const before = window.gm_authFailure;
  const onFailure = () => {
    reject();
    before?.();
  };
  window.gm_authFailure = Object.assign(onFailure, { traike: true });
  watchErrorBox();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** True once Google has rejected the browser key in this page. */
export function useGoogleKeyRejected(): boolean {
  return useSyncExternalStore(subscribe, () => rejected, () => false);
}

/** For tests: forget a rejection. */
export function resetGoogleKeyWatch(): void {
  rejected = false;
}
