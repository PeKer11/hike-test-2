"use client";

import { useCallback, useEffect, useState } from "react";

import { cleanFocusTypes, type FocusType } from "@/lib/assistant/focus";

export interface RememberedFocus {
  types: FocusType[];
  strict: boolean;
  /** false: signed out, or the account cannot store it yet. Nothing is shown then. */
  available: boolean;
}

const URL = "/api/assistant/focus";

const asMemory = (raw: unknown): RememberedFocus | null => {
  const m = raw as Partial<RememberedFocus> | null;
  return m && m.available === true ? { types: cleanFocusTypes(m.types), strict: m.strict === true, available: true } : null;
};

/** The walker's remembered attraction types, read from the account. `save` resolves false when nothing was saved. */
export function useFocusMemory(enabled = true) {
  const [memory, setMemory] = useState<RememberedFocus | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch(URL);
      if (res.ok) setMemory(asMemory(await res.json()));
    } catch {
      // Offline: nothing is shown.
    }
  }, []);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  const save = useCallback(async (change: { types?: FocusType[]; strict?: boolean }): Promise<RememberedFocus | null> => {
    try {
      const res = await fetch(URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });
      if (!res.ok) return null;
      const next = asMemory(await res.json());
      setMemory(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  return { memory, reload, save };
}
