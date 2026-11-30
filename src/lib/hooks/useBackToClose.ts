"use client";

import { useEffect, useRef } from "react";

/** Our history entries carry the ids of everything open at that point, so a layer opened inside another one is told apart. */
const STACK = "tkStack";

interface Layer {
  id: string;
  close: () => void;
}

/** What is up now, oldest first. */
let layers: Layer[] = [];
let nextId = 0;
/** Ids whose entry we have already asked the browser to leave. */
const leaving = new Set<string>();

const stackOf = (state: unknown): string[] => {
  const stack = (state as { [STACK]?: unknown } | null)?.[STACK];
  return Array.isArray(stack) ? (stack as string[]) : [];
};

function onPop() {
  const kept = stackOf(window.history.state);
  // Newest first: whatever the current entry no longer holds was just backed out of.
  for (const layer of [...layers].reverse()) if (!kept.includes(layer.id)) layer.close();
}

/** Drop the entries on top that belong to nothing any more (closed from inside), in one step. */
function dropDeadEntries() {
  const stack = stackOf(window.history.state);
  let dead = 0;
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (leaving.has(stack[i]) || layers.some((l) => l.id === stack[i])) break;
    leaving.add(stack[i]);
    dead += 1;
  }
  if (dead === 1) window.history.back();
  else if (dead > 1) window.history.go(-dead);
}

/** While `open`, the phone's Back button closes the thing: it has its own history entry for as long as it is up. */
export function useBackToClose(open: boolean, onClose: () => void, key: string) {
  const close = useRef(onClose);
  close.current = onClose;
  const idRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) return;
    // React may mount an effect twice: the entry that is still current is used again.
    const held = idRef.current;
    const reuse = held !== null && !leaving.has(held) && stackOf(window.history.state).includes(held);
    const id = reuse ? held : `${key}-${Date.now()}-${(nextId += 1)}`;
    idRef.current = id;
    if (!reuse) {
      const state = window.history.state as Record<string, unknown> | null;
      window.history.pushState({ ...state, [key]: true, [STACK]: [...stackOf(state), id] }, "");
    }
    const layer: Layer = { id, close: () => close.current() };
    if (layers.length === 0) window.addEventListener("popstate", onPop);
    layers.push(layer);
    return () => {
      layers = layers.filter((l) => l !== layer);
      if (layers.length === 0) window.removeEventListener("popstate", onPop);
      // Closed from inside: drop the entry, so Back is not spent on it.
      setTimeout(dropDeadEntries, 0);
    };
  }, [open, key]);
}
