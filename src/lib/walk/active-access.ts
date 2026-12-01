import { isAccess, type Access } from "./access";

/** The walk being planned or walked needs a stroller / wheelchair route; mid-walk requests (rejoin, shortcuts, options) read it from here. */
let active: Access | undefined;

export function setActiveAccess(access: unknown): void {
  active = isAccess(access) ? access : undefined;
}

/** Spread into a request body that is routed on the server. */
export function accessBody(): { access?: Access } {
  return active ? { access: active } : {};
}

const offListeners = new Set<() => void>();

/** The walker switched the mode off by hand: everything that holds its own copy (the planner chat's pill) drops it too. */
export function turnOffActiveAccess(): void {
  active = undefined;
  offListeners.forEach((listener) => listener());
}

export function onAccessTurnedOff(listener: () => void): () => void {
  offListeners.add(listener);
  return () => void offListeners.delete(listener);
}
