import { useSyncExternalStore } from "react";

import type { Coordinates } from "@/lib/types";

/**
 * Where the walker is, as the planner already knows it (its one GPS watch). Map popups read it to say how far a place is;
 * this module never asks for a location itself. Empty until the planner has a fix.
 */
let position: Coordinates | null = null;
let lang: "he" | "en" = "en";
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function publishUserPosition(next: Coordinates | null): void {
  if (position === next) return;
  if (position && next && position.lat === next.lat && position.lng === next.lng) return;
  position = next;
  emit();
}

export function clearUserPosition(): void {
  publishUserPosition(null);
}

export function publishUserLang(next: "he" | "en"): void {
  if (lang === next) return;
  lang = next;
  emit();
}

export function getUserPosition(): Coordinates | null {
  return position;
}

export function getUserLang(): "he" | "en" {
  return lang;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUserPosition(): Coordinates | null {
  return useSyncExternalStore(subscribe, getUserPosition, () => null);
}

export function useUserLang(): "he" | "en" {
  return useSyncExternalStore(subscribe, getUserLang, () => "en");
}
