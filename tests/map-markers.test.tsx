import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReactNode } from "react";

// react-leaflet is the one thing here that cannot run: its components need a
// live Leaflet map in the React context, which jsdom has no viewport for. The
// stand-ins render the marker as a button carrying the icon's own HTML, so
// everything actually asserted below — which icon a marker gets, and what a tap
// on it does — is still MapMarkers' own output rather than a mock's.
vi.mock("react-leaflet", () => ({
  Marker: ({
    icon,
    eventHandlers,
    children,
  }: {
    icon: { options: { html: string } };
    eventHandlers?: { click?: () => void };
    children?: ReactNode;
  }) => (
    <button
      type="button"
      data-testid="marker"
      data-icon={icon.options.html}
      onClick={() => eventHandlers?.click?.()}
    >
      {children}
    </button>
  ),
  Popup: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Tooltip: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

const { MapMarkers } = await import(
  "@/components/map/MapMarkers"
);

function waypoint(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Stop ${id}`,
    coordinates: { lat: 32.08, lng: 34.78 },
    required: true,
    isStart: false,
    isEnd: false,
    ...overrides,
  };
}

const stops = [
  waypoint("w1", { isStart: true }),
  waypoint("w2"),
  waypoint("w3"),
  waypoint("w4", { isEnd: true }),
];

const { pinHtml, startHtml, endMarkers, PIN_RING_COLOR } = await import("@/components/map/pins");

afterEach(cleanup);

describe("pinHtml", () => {
  it("rings a pinned marker and leaves an unpinned one without the ring", () => {
    expect(pinHtml({ label: "2", pinned: true })).toContain(`box-shadow:0 0 0 3px ${PIN_RING_COLOR}`);
    expect(pinHtml({ label: "2" })).not.toContain(PIN_RING_COLOR);
  });

  it("is a green disc with a white ring and number, themable for the night, centred in a 44px hit area (round 58)", () => {
    const html = pinHtml({ label: "3", pinned: true });
    expect(html).toContain("background:var(--pin-fill, #0E7847)");
    expect(html).toContain("border:2.5px solid var(--pin-ring, #FFFFFF)");
    expect(html).toContain("color:var(--pin-ink, #FFFFFF)");
    expect(html).toContain("width:44px;height:44px");
    expect(html).toContain(">3<");
    expect(html).not.toContain("pin-map.png");
    expect(html).not.toMatch(/#dc2626|#16a34a|#2563eb/);
  });

  it("paints the next stop orange with a dark number, and a passed stop with a check instead of its number", () => {
    const next = pinHtml({ label: "2", next: true });
    expect(next).toContain("background:#FF8A44");
    expect(next).toContain("color:#152A28");
    const done = pinHtml({ label: "1", visited: true });
    expect(done).toContain("data-visited");
    expect(done).toContain("<path d=\"M5 12.5");
    expect(done).not.toContain(">1<");
  });

  it("marks the next stop and the finish differently", () => {
    expect(pinHtml({ label: "1", next: true })).toContain("data-halo");
    expect(pinHtml({ label: "3", finish: true })).toContain("data-flag");
    expect(pinHtml({ finish: true })).toContain('data-pin="finish"');
    expect(startHtml()).toContain('data-pin="start"');
  });
});

describe("endMarkers", () => {
  const at = (lat: number, lng = 34) => ({ lat, lng });
  const stop = { id: "s", name: "S", coordinates: at(32.01), required: true, isStart: true, isEnd: true };

  it("a loop has one flag, at its start", () => {
    expect(endMarkers([at(32), at(32.01), at(32)], [stop])).toEqual({ finish: at(32) });
  });

  it("a walk that ends at a stop flags that stop's pin, and marks the start", () => {
    expect(endMarkers([at(32), at(32.01)], [stop])).toEqual({ start: at(32), finishStopId: "s" });
  });

  it("leaves the start disc out while the walker stands on it, and flags an end away from any stop", () => {
    expect(endMarkers([at(32), at(32.02)], [stop], at(32))).toEqual({ finish: at(32.02) });
  });
});

describe("MapMarkers pinning", () => {
  it("rings every pinned stop and no others", () => {
    render(<MapMarkers waypoints={stops} pinnedIds={["w2", "w4"]} onTogglePin={vi.fn()} />);

    const ringed = screen
      .getAllByTestId("marker")
      .map((el) => el.getAttribute("data-icon") ?? "")
      .map((html) => html.includes(PIN_RING_COLOR));

    expect(ringed).toEqual([false, true, false, true]);
  });

  it("reports the tapped stop's id so the same toggle the list uses can run", () => {
    const onTogglePin = vi.fn();
    render(<MapMarkers waypoints={stops} pinnedIds={[]} onTogglePin={onTogglePin} />);

    fireEvent.click(screen.getAllByTestId("marker")[2]);

    expect(onTogglePin).toHaveBeenCalledWith("w3");
  });

  it("reports the id again when an already-pinned stop is tapped, so a second tap unpins", () => {
    const onTogglePin = vi.fn();
    render(<MapMarkers waypoints={stops} pinnedIds={["w3"]} onTogglePin={onTogglePin} />);

    fireEvent.click(screen.getAllByTestId("marker")[2]);

    expect(onTogglePin).toHaveBeenCalledWith("w3");
  });

  it("says which way the pin went, so a tap on a divIcon is not silent", () => {
    render(<MapMarkers waypoints={stops} pinnedIds={["w3"]} onTogglePin={vi.fn()} />);

    expect(screen.getByText(/Pinned — kept when the walk is rebuilt/)).toBeTruthy();
    expect(screen.getAllByText(/Tap to pin/)).toHaveLength(3);
  });

  it("says the pin hint in Hebrew, with no Latin text and no raw coordinates", () => {
    render(<MapMarkers waypoints={stops} pinnedIds={["w3"]} onTogglePin={vi.fn()} lang="he" />);

    const hints = screen.getAllByTestId("pin-hint");
    expect(hints).toHaveLength(stops.length);
    expect(screen.getAllByText("הקישו כדי לנעוץ — העצירה תישאר גם כשהמסלול ייבנה מחדש.")).toHaveLength(3);
    expect(screen.getByText("נעוץ — יישאר כשהמסלול ייבנה מחדש. הקישו שוב לביטול.")).toBeTruthy();
    for (const h of hints) expect(h.textContent).not.toMatch(/[A-Za-z]/);
    expect(screen.queryByText(/32\.08000/)).toBeNull();
  });

  it("offers no pinning at all when the map is not showing a walk's own stops", () => {
    render(<MapMarkers waypoints={stops} />);

    expect(screen.queryByText(/Tap to pin/)).toBeNull();
    for (const marker of screen.getAllByTestId("marker")) {
      expect(marker.getAttribute("data-icon")).not.toContain(PIN_RING_COLOR);
    }
  });

  it("leaves an unpinnable marker's tap inert rather than throwing", () => {
    render(<MapMarkers waypoints={stops} />);

    expect(() => fireEvent.click(screen.getAllByTestId("marker")[1])).not.toThrow();
  });
});
