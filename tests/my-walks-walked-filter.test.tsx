import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MyWalksPanel } from "@/components/walks/MyWalksPanel";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import type { WalkWithRuns } from "@/lib/walks/walk-runs";

const mk = (id: string, title: string, status: SavedWalk["status"]): SavedWalk => ({
  id, title, status, areaLabel: null, start: { lat: 32, lng: 34.8 }, totalMin: 60, distanceM: 3000,
  stops: [{ name: "Cafe", category: "food", lat: 32.01, lng: 34.8 }], params: {}, visibility: "private", createdAt: "2026-11-01T10:00:00Z", completedAt: null,
});
const wrap = (walk: SavedWalk, runCount = 0): WalkWithRuns => ({ walk, runs: runCount ? [{ id: "r", startedAt: "2026-11-02T10:00:00Z", minutes: 30, distanceM: 1000, lastStopIndex: null } as never] : [], runCount, lastRunAt: null, isDraft: walk.status === "planned" });

const listed: WalkWithRuns[] = [wrap(mk("a", "Done walk", "completed")), wrap(mk("b", "Ran walk", "saved"), 2), wrap(mk("c", "Draft walk", "planned"))];

vi.mock("@/lib/walks/walk-history", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/walks/walk-history")>()),
  withWalkClient: async (fn: (c: unknown, u: string) => unknown) => fn({}, "u"),
  updateWalk: vi.fn(),
  deleteWalk: vi.fn(),
}));
vi.mock("@/lib/walks/saved-walks", () => ({ listMyWalksOrThrow: async () => listed.map((i) => i.walk) }));
vi.mock("@/lib/walks/walk-runs", () => ({ fetchWalksWithRuns: async () => listed }));

afterEach(cleanup);

describe("My walks: Walked filter", () => {
  it("is the first chip and shows only walked walks (completed or run at least once)", async () => {
    render(<MyWalksPanel isSignedIn refreshKey={0} onWalkAgain={vi.fn()} />);
    await screen.findByText("Draft walk");
    const chips = screen.getByRole("group", { name: "Filter walks" }).querySelectorAll("button");
    expect(chips[0].textContent).toBe("Walked");
    fireEvent.click(chips[0]);
    expect(screen.getByText("Done walk")).toBeTruthy();
    expect(screen.getByText("Ran walk")).toBeTruthy();
    expect(screen.queryByText("Draft walk")).toBeNull();
  });

  it("speaks Hebrew", async () => {
    render(<MyWalksPanel isSignedIn refreshKey={0} onWalkAgain={vi.fn()} lang="he" />);
    await screen.findByText("Draft walk");
    expect(screen.getByRole("button", { name: "הלכתי" })).toBeTruthy();
  });
});
