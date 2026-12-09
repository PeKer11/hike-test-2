import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MeView } from "@/components/shell/MeView";
import { PlannerBridge } from "@/lib/shell/planner-bridge";
import { formatDistance } from "@/lib/utils/geo";
import { UNITS_KEY, getUnits, setUnits } from "@/lib/utils/units";
import { useUnits } from "@/lib/utils/use-units";

// Node's own experimental localStorage can shadow jsdom's, so use a plain store.
function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Probe() {
  const units = useUnits();
  return <span data-testid="probe">{formatDistance(2500, "en", units)}</span>;
}

function renderMe(lang: "en" | "he") {
  return render(
    <>
      <Probe />
      <MeView lang={lang} settings={null} bridge={new PlannerBridge()} signedIn={false} walkLive={false} />
    </>,
  );
}

describe("Me: distance units", () => {
  it("defaults to km", () => {
    expect(getUnits()).toBe("km");
    renderMe("en");
    expect(screen.getByRole("radio", { name: "km" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("probe").textContent).toBe("2.5 km");
  });

  it("tapping miles stores it and updates a distance elsewhere", () => {
    renderMe("en");
    fireEvent.click(screen.getByRole("radio", { name: "miles" }));
    expect(localStorage.getItem(UNITS_KEY)).toBe("miles");
    expect(screen.getByRole("radio", { name: "miles" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("probe").textContent).toBe("1.6 mi");
    act(() => setUnits("km"));
    expect(screen.getByTestId("probe").textContent).toBe("2.5 km");
  });

  it("is labelled in Hebrew", () => {
    renderMe("he");
    expect(screen.getByRole("radio", { name: "ק״מ" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "מיילים" })).toBeTruthy();
  });
});
