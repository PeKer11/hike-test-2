import type { Coordinates } from "@/lib/types";

/** Walks kept per Plan visit; the oldest is dropped past this. */
export const MAX_PLAN_VERSIONS = 10;

/** One walk built during this Plan visit. `data` is whatever the caller needs to put that walk back exactly. */
export interface PlanVersion<T> {
  id: number;
  key: string;
  stops: number;
  minutes: number;
  data: T;
}

export interface PlanVersions<T> {
  items: PlanVersion<T>[];
  currentId: number | null;
  nextId: number;
}

export const emptyVersions = <T>(): PlanVersions<T> => ({ items: [], currentId: null, nextId: 1 });

/** Two walks are the same version when their stops, in order, and their line are the same. */
export function versionKey(stopIds: readonly string[], geometry: readonly Coordinates[]): string {
  const at = (c: Coordinates | undefined) => (c ? `${c.lat.toFixed(5)},${c.lng.toFixed(5)}` : "-");
  const mid = geometry[Math.floor(geometry.length / 2)];
  return `${stopIds.join("|")}#${geometry.length}#${at(geometry[0])}#${at(mid)}#${at(geometry[geometry.length - 1])}`;
}

/**
 * Keeps a walk as a version and makes it the current one. A walk already kept (same key) is not added twice: it
 * just becomes current again.
 */
export function recordVersion<T>(
  state: PlanVersions<T>,
  entry: { key: string; stops: number; minutes: number; data: T },
): PlanVersions<T> {
  const same = state.items.find((v) => v.key === entry.key);
  if (same) return state.currentId === same.id ? state : { ...state, currentId: same.id };
  const added: PlanVersion<T> = { id: state.nextId, ...entry };
  return {
    items: [...state.items, added].slice(-MAX_PLAN_VERSIONS),
    currentId: added.id,
    nextId: state.nextId + 1,
  };
}

export function selectVersion<T>(state: PlanVersions<T>, id: number): PlanVersions<T> {
  return state.items.some((v) => v.id === id) ? { ...state, currentId: id } : state;
}

/** The current walk changed in place (the back-way swap, or back to the shorter way): its version now holds it. */
export function replaceCurrentVersion<T>(
  state: PlanVersions<T>,
  entry: { key: string; stops: number; minutes: number; data: T },
): PlanVersions<T> {
  if (state.currentId === null) return state;
  return { ...state, items: state.items.map((v) => (v.id === state.currentId ? { ...v, ...entry } : v)) };
}

/** The bar shows only when there is a walk to go back to. */
export const showsVersionBar = (state: PlanVersions<unknown>): boolean => state.items.length >= 2;

export function versionLabel(v: Pick<PlanVersion<unknown>, "stops" | "minutes">, lang: "he" | "en"): string {
  const min = Math.round(v.minutes);
  return lang === "he" ? `${v.stops} תחנות · ${min} דק׳` : `${v.stops} ${v.stops === 1 ? "stop" : "stops"} · ${min} min`;
}
