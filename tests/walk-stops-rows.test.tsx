import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AttractionDistancesPanel } from "@/components/walk/AttractionDistancesPanel";
import type { Attraction } from "@/lib/types";

afterEach(cleanup);

const stop = (id: string, name: string): Attraction => ({ id, name, coordinates: { lat: 32, lng: 34 }, category: "landmark", avgVisitMinutes: 10, tags: {} });
const stops = [stop("a", "A"), stop("b", "B"), stop("c", "C")];

describe("walk details stops (rows)", () => {
  it("shows the bar, the progress, the current row with skip and pin, and folds done stops until asked", () => {
    const onSkip = vi.fn();
    const onTogglePin = vi.fn();
    render(<AttractionDistancesPanel rows lang="en" attractions={stops} attractionDistances={{ a: 0, b: 200, c: 1100 }} visitedIds={["a"]} onSkip={onSkip} onTogglePin={onTogglePin} />);
    expect(screen.getByText("Stops")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    expect(screen.queryByText("A")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Show 1 done/ }));
    expect(screen.getByText("A")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Skip B" }));
    expect(onSkip).toHaveBeenCalledWith("b");
    fireEvent.click(screen.getByRole("button", { name: "Pin C" }));
    expect(onTogglePin).toHaveBeenCalledWith("c");
    // Numbered by the plan's order.
    expect(screen.getByText("3")).toBeTruthy();
  });
});
