import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OffRouteCard } from "@/components/walk/OffRouteCard";

const props = {
  mode: "ask" as const,
  lang: "he" as const,
  distanceM: 40,
  hint: null,
  busy: false,
  signedIn: true,
  onBack: vi.fn(),
  onBest: vi.fn(),
  onTalk: vi.fn(),
  onDismiss: vi.fn(),
};

/** jsdom has no layout: every box reports this height. */
function boxHeight(h: number) {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(h);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("off-route card in a short map area", () => {
  it("shows the pill instead of a clipped card", () => {
    boxHeight(160);
    render(<OffRouteCard {...props} />);
    expect(screen.getByTestId("off-route-pill")).toBeTruthy();
    expect(screen.queryByTestId("off-route-card")).toBeNull();
  });

  it("opens the card over the whole screen from the pill, so it is not clipped by the short map area", () => {
    boxHeight(160);
    render(<OffRouteCard {...props} />);
    fireEvent.click(screen.getByTestId("off-route-pill"));
    expect(screen.getByTestId("off-route-card").closest(".fixed.inset-0")).not.toBeNull();
    // Folding it gives the pill back, and the pill gives the whole card again.
    fireEvent.click(screen.getByTestId("off-route-scrim"));
    fireEvent.click(screen.getByTestId("off-route-pill"));
    expect(screen.getByTestId("off-route-card").closest(".fixed.inset-0")).not.toBeNull();
  });

  it("brought back from the pill after the map got short, opens over the whole screen on the first tap", () => {
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
    render(<OffRouteCard {...props} />);
    fireEvent.click(screen.getByTestId("off-route-scrim"));
    height.mockReturnValue(160); // the chat opened in the sheet meanwhile
    fireEvent.click(screen.getByTestId("off-route-pill"));
    expect(screen.getByTestId("off-route-card").closest(".fixed.inset-0")).not.toBeNull();
  });

  it("brought back from the pill with room, stays in the map area", () => {
    boxHeight(700);
    render(<OffRouteCard {...props} />);
    fireEvent.click(screen.getByTestId("off-route-scrim"));
    fireEvent.click(screen.getByTestId("off-route-pill"));
    expect(screen.getByTestId("off-route-card").closest(".fixed")).toBeNull();
  });

  it("shows the card as before when there is room", () => {
    boxHeight(700);
    render(<OffRouteCard {...props} />);
    expect(screen.getByTestId("off-route-card").getAttribute("data-tier")).toBe("full");
    expect(screen.queryByTestId("off-route-pill")).toBeNull();
    expect(screen.getByTestId("off-route-card").closest(".fixed")).toBeNull();
  });
});
