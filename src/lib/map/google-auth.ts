import { useSyncExternalStore } from "react";

/**
 * Google calls `window.gm_authFailure` when it rejects the browser key (an address the key does not allow, such as a
 * random preview URL, or a key that was blocked). Just before that it replaces every method of every `google.maps`
 * class with a no-op, so the next Google call from our code throws (a Line's setPath: "reading 'setAt'") and the map
 * screen falls to its error screen. Once this fires the map switches to the Leaflet map instead.
 */
let rejected = false;
const listeners = new Set<() => void>();

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

/** Installs the handler once; keeps any handler that was there before. Must run before the Maps script loads. */
export function watchGoogleKey(): void {
  if (typeof window === "undefined" || (window.gm_authFailure as { traike?: boolean } | undefined)?.traike) return;
  const before = window.gm_authFailure;
  const onFailure = () => {
    rejected = true;
    listeners.forEach((l) => l());
    before?.();
  };
  window.gm_authFailure = Object.assign(onFailure, { traike: true });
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
