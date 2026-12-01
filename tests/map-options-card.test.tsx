import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MapGlyphs } from "@/components/map/MapGlyphs";
import { DisplaySection, MapOptionsCard } from "@/components/map/MapOptionsCard";

vi.mock("@/components/theme/ThemeToggle", () => ({ ThemeToggle: () => <div /> }));

afterEach(cleanup);

const base = { mapType: "map" as const, onMapType: vi.fn(), showMapType: true };

describe("map controls moved into Details", () => {
  it("switches the base map from Details; the place layers are pills on the map, not switches here", () => {
    const onMapType = vi.fn();
    render(<MapOptionsCard {...base} onMapType={onMapType} />);
    fireEvent.click(screen.getByRole("radio", { name: "Satellite" }));
    expect(onMapType).toHaveBeenCalledWith("satellite");
    expect(screen.queryByRole("switch", { name: /Top-rated/ })).toBeNull();
  });

  it("has no account rows: a stray tap in a walk must not lead to the password pages", () => {
    const { container } = render(<MapOptionsCard {...base} />);
    expect(container.querySelector('a[href="/forgot-password"]')).toBeNull();
  });

  it("puts the scroll target id only on the copy that asks for it", () => {
    const { container } = render(
      <>
        <MapOptionsCard {...base} />
        <DisplaySection id="walk-details-display" mapType="map" onMapType={vi.fn()} showMapType />
      </>,
    );
    expect(container.querySelectorAll("#walk-details-display")).toHaveLength(1);
  });

  it("omits the satellite control on the Leaflet map", () => {
    render(<MapOptionsCard {...base} showMapType={false} />);
    expect(screen.queryByRole("radio", { name: "Satellite" })).toBeNull();
  });
});

describe("the two glyphs", () => {
  it("shows follow (pressed while following) and layers", () => {
    const onLayers = vi.fn();
    render(<MapGlyphs showFollow following onFollow={vi.fn()} onLayers={onLayers} />);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getByLabelText("Re-centre on me").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByLabelText("Map layers"));
    expect(onLayers).toHaveBeenCalled();
  });
});
