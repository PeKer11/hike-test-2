import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordRun = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/lib/walks/walk-runs", async (original) => ({ ...(await original<object>()), recordRun }));

import { HomeView } from "@/components/shell/HomeView";
import { PlannerBridge } from "@/lib/shell/planner-bridge";
import { ACTIVE_WALK_KEY, ACTIVE_WALK_MAX_AGE_MS } from "@/lib/walk/active-walk-store";

const savedAt = Date.now() - ACTIVE_WALK_MAX_AGE_MS - 60_000;
const home = (walkLive: boolean) =>
  render(<HomeView greetingName={null} lang="en" bridge={new PlannerBridge()} walkLive={walkLive} signedIn={false} onNavigate={vi.fn()} />);

beforeEach(() => {
  recordRun.mockClear();
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  localStorage.setItem(
    ACTIVE_WALK_KEY,
    JSON.stringify({ walkId: "w1", plan: { orderedAttractions: [{ id: "a" }, { id: "b" }] }, visitedIds: ["a"], startedAt: savedAt - 30 * 60_000, savedAt }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Home records a walk that was closed mid-way", () => {
  it("once, when the app opens", () => {
    home(false);
    cleanup();
    home(false);
    expect(recordRun).toHaveBeenCalledTimes(1);
    expect(recordRun).toHaveBeenCalledWith("w1", expect.objectContaining({ minutes: 30, lastStopIndex: 1 }));
  });

  it("not while a walk is live: its own End records it", () => {
    home(true);
    expect(recordRun).not.toHaveBeenCalled();
  });
});
