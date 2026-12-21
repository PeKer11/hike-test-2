"use client";

import { useBrowserLang } from "@/lib/hooks/useBrowserLang";
import type { WalkSettings } from "@/lib/types/walk-settings";

/** Hebrew or English for the shell's own words: the walker's setting, else the browser's language. */
export function useShellLang(settings: WalkSettings | null): "he" | "en" {
  const browser = useBrowserLang();
  const chosen = settings?.uiLanguage;
  if (chosen === "he" || chosen === "en") return chosen;
  return browser?.toLowerCase().startsWith("he") ? "he" : "en";
}
