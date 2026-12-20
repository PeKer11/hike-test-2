import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlanTicketActions } from "@/components/shell/PlanCard";
import { MyWalksPanel } from "@/components/walks/MyWalksPanel";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import type { WalkWithRuns } from "@/lib/walks/walk-runs";

const walk: SavedWalk = {
  id: "p", title: "Market walk", status: "planned", areaLabel: null, start: { lat: 32, lng: 34.8 }, totalMin: 60, distanceM: 3000,
  stops: [{ name: "Cafe", category: "food", lat: 32.01, lng: 34.8 }], params: {}, visibility: "private", createdAt: "2026-11-01T10:00:00Z", completedAt: null,
};
const listed: WalkWithRuns[] = [{ walk, runs: [], runCount: 0, lastRunAt: null, isDraft: false }];

const updateWalk = vi.fn(async () => true);
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("@/lib/walks/walk-history", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/walks/walk-history")>()),
  withWalkClient: async (fn: (c: unknown, u: string) => unknown) => fn({}, "u"),
  updateWalk: (...a: unknown[]) => updateWalk(...(a as [])),
  deleteWalk: vi.fn(),
}));
vi.mock("@/lib/walks/saved-walks", () => ({ listMyWalksOrThrow: async () => listed.map((i) => i.walk) }));
vi.mock("@/lib/walks/walk-runs", () => ({ fetchWalksWithRuns: async () => listed }));
vi.mock("@/lib/walks/variant-client", () => ({ requestVariant: vi.fn() }));

afterEach(cleanup);

describe("Save is a toggle", () => {
  it("ready plan: saved is pressed and still tappable", () => {
    const onSave = vi.fn();
    render(<PlanTicketActions startLabel="Start walk" onStart={vi.fn()} saveLabel="Saved" saved onSave={onSave} />);
    const btn = screen.getByRole("button", { name: "Saved" });
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(btn);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("ready plan: unsaved is not pressed", () => {
    render(<PlanTicketActions startLabel="Start walk" onStart={vi.fn()} saveLabel="Save" onSave={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("details page: tap saves, a second tap un-saves", async () => {
    window.history.pushState(null, "", "/app?view=walks&walk=p");
    render(<MyWalksPanel isSignedIn refreshKey={0} onWalkAgain={vi.fn()} onEditAsNew={vi.fn()} />);
    await screen.findByTestId("walk-detail");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateWalk).toHaveBeenLastCalledWith("p", { status: "saved" });
    const saved = await screen.findByRole("button", { name: "Saved" });
    expect(saved.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(saved);
    expect(updateWalk).toHaveBeenLastCalledWith("p", { status: "planned" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" }).getAttribute("aria-pressed")).toBe("false"));
  });
});
