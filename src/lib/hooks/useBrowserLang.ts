"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** The browser's language. Null on the server and in the first client render, so the page hydrates with the words the server sent. */
export function useBrowserLang(): string | null {
  return useSyncExternalStore(never, () => navigator.language ?? null, () => null);
}
