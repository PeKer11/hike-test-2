/** R6-5 E1: the planner's "What's around" tile, and a map that shows once the top-rated layer is on. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_WALK_SETTINGS } from "@/lib/types/walk-settings";

vi.mock("@/components/map", () => ({ DynamicMap: () => <div data-testid="map" /> }));
vi.mock("@/components/map/DynamicMap", () => ({ DynamicMap: () => <div data-testid="map" />, usesGoogleMap: true }));
vi.mock("@vis.gl/react-google-maps", () => ({ APIProvider: ({ children }: { children: unknown }) => children, Map: () => null, AdvancedMarker: () => null, useMap: () => null, useMapsLibrary: () => null }));
vi.mock("@/lib/hooks/useIsSignedIn", () => ({ useIsSignedIn: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/components/assistant/AssistantChat", () => ({ AssistantChat: () => null }));

const { WalkPlannerApp } = await import("@/components/planner/WalkPlannerApp");

let store: Record<string, string>;
beforeEach(() => {
  store = { "walk-settings": JSON.stringify({ ...DEFAULT_WALK_SETTINGS, uiLanguage: "he" }) };
  vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k], clear: () => void (store = {}) });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ places: [] }))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const hiddenAbove = (el: HTMLElement) => {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) if (n.classList.contains("hidden")) return true;
  return false;
};

describe("What's around entry (R6-5 E1)", () => {
  it("the plan screen has the 'מה יש סביבי' tile, and it opens the screen", async () => {
    render(<WalkPlannerApp />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "מה יש סביבי" }));
    await act(async () => {});
    expect(screen.getByRole("dialog", { name: "מה יש סביבי" })).toBeTruthy();
  });

  it("with no plan, turning on the top-rated layer shows the map", async () => {
    render(<WalkPlannerApp />);
    await act(async () => {});
    expect(hiddenAbove(screen.getByTestId("map"))).toBe(true);
    fireEvent.click(screen.getByRole("switch", { name: /מקומות מדורגים על המפה/ }));
    await act(async () => {});
    expect(hiddenAbove(screen.getByTestId("map"))).toBe(false);
  });
});

describe("the planner's header in Hebrew (review S12)", () => {
  it("the advanced screen shows no English in its header and planning-mode picker", async () => {
    render(<WalkPlannerApp />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /מתקדם/ }));
    await act(async () => {});
    expect(screen.getByTitle("חזרה לבניית הליכה פשוטה")).toBeTruthy();
    expect(screen.queryByText("Planning mode")).toBeNull();
    for (const name of ["ידני", "שביל", "הליכה בעיר"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.queryByAltText("Traike walking guide")).toBeNull();
  });
});
