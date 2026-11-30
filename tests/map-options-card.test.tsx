import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MapGlyphs } from "@/components/map/MapGlyphs";
import { DisplaySection, MapOptionsCard } from "@/components/map/MapOptionsCard";

vi.mock("@/components/theme/ThemeToggle", () => ({ ThemeToggle: () => <div /> }));
vi.mock("@/components/map/top-rated-groups", () => ({ GROUPS: { food: { label: "Food", glyph: null, color: "#000" } } }));

afterEach(cleanup);

const base = { mapType: "map" as const, onMapType: vi.fn(), showMapType: true, topRatedNote: "" };

describe("map controls moved into Details", () => {
  it("switches base map and top rated from Details", () => {
    const onMapType = vi.fn();
    const onTopRated = vi.fn();
    render(<MapOptionsCard {...base} onMapType={onMapType} topRated={false} onTopRated={onTopRated} />);
    fireEvent.click(screen.getByRole("radio", { name: "Satellite" }));
    expect(onMapType).toHaveBeenCalledWith("satellite");
    fireEvent.click(screen.getByRole("switch", { name: /Top-rated places/ }));
    expect(onTopRated).toHaveBeenCalledWith(true);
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

  it("omits the satellite and top-rated controls on the Leaflet map", () => {
    render(<MapOptionsCard {...base} showMapType={false} />);
    expect(screen.queryByRole("radio", { name: "Satellite" })).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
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
