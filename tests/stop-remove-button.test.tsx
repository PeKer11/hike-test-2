import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("react-leaflet", () => ({
  Marker: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Popup: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Tooltip: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

const { MapMarkers } = await import("@/components/map/MapMarkers");
const { canRemoveStop, removeStopLabel } = await import("@/components/map/pin-hint");

const wp = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Stop ${id}`,
  coordinates: { lat: 32.08, lng: 34.78 },
  required: true,
  isStart: false,
  isEnd: false,
  ...extra,
});

afterEach(cleanup);

describe("remove a stop from the map popup", () => {
  it("offers the button only with a handler, and calls it with the stop id", () => {
    const onRemoveStop = vi.fn();
    const { rerender } = render(<MapMarkers waypoints={[wp("a")]} onTogglePin={vi.fn()} />);
    expect(screen.queryByTestId("remove-stop")).toBeNull();
    rerender(<MapMarkers waypoints={[wp("a")]} onTogglePin={vi.fn()} onRemoveStop={onRemoveStop} />);
    fireEvent.click(screen.getByTestId("remove-stop"));
    expect(onRemoveStop).toHaveBeenCalledWith("a");
  });

  it("never for the finish marker or a visited stop", () => {
    render(<MapMarkers waypoints={[wp("a"), wp("b"), wp("fin", { destination: true })]} visitedIds={["b"]} onRemoveStop={vi.fn()} />);
    expect(screen.getAllByTestId("remove-stop")).toHaveLength(1);
  });

  it("has a Hebrew and an English label", () => {
    expect(removeStopLabel("he")).toBe("הסרה מהמסלול");
    expect(removeStopLabel("en")).toBe("Remove from walk");
    expect(canRemoveStop({ id: "x" }, ["x"])).toBe(false);
    expect(canRemoveStop({ id: "x" }, [], "x")).toBe(false);
  });
});
