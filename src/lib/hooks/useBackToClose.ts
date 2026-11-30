"use client";

import { useEffect, useRef } from "react";

/** How many openers hold each history key: React may mount an effect twice, and only the last one gone takes the entry back. */
const holders: Record<string, number> = {};

/** While `open`, the phone's Back button closes the thing: it has its own history entry for as long as it is up. */
export function useBackToClose(open: boolean, onClose: () => void, key: string) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    holders[key] = (holders[key] ?? 0) + 1;
    if (!window.history.state?.[key]) window.history.pushState({ [key]: true }, "");
    const onPop = () => close.current();
    window.addEventListener("popstate", onPop);
    return () => {
      holders[key] -= 1;
      window.removeEventListener("popstate", onPop);
      // Closed from inside: drop the entry, so Back is not spent on it.
      setTimeout(() => {
        if (!holders[key] && window.history.state?.[key]) window.history.back();
      }, 0);
    };
  }, [open, key]);
}
