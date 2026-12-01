import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { QuietBoundary, ScreenBoundary } from "@/components/ui/ScreenBoundary";

function Boom(): never {
  throw new TypeError("bad pin");
}

describe("boundaries", () => {
  it("a layer that throws is dropped and its siblings stay", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <div>
        <QuietBoundary name="layer"><Boom /></QuietBoundary>
        <span>stop pins</span>
      </div>,
    );
    expect(screen.getByText("stop pins")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the error screen carries what threw", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ScreenBoundary name="map" lang="he"><Boom /></ScreenBoundary>);
    expect(screen.getByRole("alert").textContent).toContain("TypeError: bad pin");
  });
});
