import { statSync, readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HomeView, RouteThumb } from "@/components/shell/HomeView";
import { PlannerBridge } from "@/lib/shell/planner-bridge";
import { withWalkClient } from "@/lib/walks/walk-history";
import type { SavedWalk } from "@/lib/walks/saved-walks";

// Signed-in Home reads the last walks through this; each test that needs walks hands them in.
vi.mock("@/lib/walks/walk-history", async (orig) => ({ ...(await orig<typeof import("@/lib/walks/walk-history")>()), withWalkClient: vi.fn(async () => null) }));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

function setup(over: { greetingName?: string | null; lang?: "he" | "en" } = {}) {
  const onNavigate = vi.fn();
  render(
    <HomeView greetingName={over.greetingName ?? null} lang={over.lang ?? "en"} bridge={new PlannerBridge()} walkLive={false} signedIn={false} onNavigate={onNavigate} />,
  );
  return onNavigate;
}

describe("Home", () => {
  it("offers the plan button in the strip, and no second row that only opens Plan again (round 58 design)", () => {
    const onNavigate = setup();
    fireEvent.click(screen.getByRole("button", { name: /Plan my walk/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("plan");
    expect(screen.queryByRole("button", { name: /My own walk/ })).toBeNull();
  });

  it("opens the city chooser from the city chip", () => {
    const onNavigate = setup();
    const chip = document.querySelector(".r33-city") as HTMLButtonElement;
    fireEvent.click(chip);
    expect(onNavigate).toHaveBeenLastCalledWith("plan");
  });

  it("greets with the time of day only: no name, no email", () => {
    setup({ greetingName: "Dana" });
    const h1 = screen.getByRole("heading", { level: 1 }).textContent ?? "";
    expect(h1).toMatch(/Good (morning|afternoon|evening)/);
    expect(h1).not.toContain("Dana");
    expect(h1).not.toMatch(/@/);
  });

  it("has at most four blocks, and no last-walk section when there is no walk", () => {
    setup();
    expect(document.querySelectorAll("h1, section").length).toBeLessThanOrEqual(4);
    expect(screen.queryByTestId("home-last-walk")).toBeNull();
  });

  it("speaks Hebrew", () => {
    setup({ lang: "he" });
    expect(screen.getByRole("button", { name: /תכנן לי הליכה/ })).toBeTruthy();
  });

  it("shows the What's around tile only when that feature exists, and opens it", () => {
    const bridge = new PlannerBridge();
    const openExplore = vi.fn();
    bridge.publish({ exploreAvailable: true }, undefined, { openExplore } as never);
    const onNavigate = vi.fn();
    render(<HomeView greetingName={null} lang="en" bridge={bridge} walkLive={false} signedIn={false} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("button", { name: /What's around/ }));
    expect(openExplore).toHaveBeenCalled();
    expect(onNavigate).toHaveBeenLastCalledWith("plan");
    cleanup();
    setup();
    expect(screen.queryByRole("button", { name: /What's around/ })).toBeNull();
  });
});

describe("Home look (round 34)", () => {
  it("has no hero photo and no vibe carousel: the plan strip is the one action block", () => {
    setup();
    expect(document.querySelector("header")).toBeNull();
    expect(document.querySelector(".r58-start")).toBeTruthy();
    expect(screen.queryByTestId("home-vibes")).toBeNull();
  });

  it("while a walk is live: back to the walk, and Plan stays reachable", () => {
    const onNavigate = vi.fn();
    render(<HomeView greetingName={null} lang="en" bridge={new PlannerBridge()} walkLive signedIn={false} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("button", { name: /Back to the walk/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("walk");
    fireEvent.click(screen.getByRole("button", { name: /^Plan a new walk$/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("plan");
  });
});

describe("Home last-walk card", () => {
  it("shows the walk in progress with real stops and resumes it on tap", () => {
    const a = (id: string, name: string) => ({ id, name, coordinates: { lat: 32.08, lng: 34.77 }, category: "landmark", avgVisitMinutes: 5, tags: {} });
    const snap = {
      plan: { orderedAttractions: [a("1", "Park"), a("2", "Cafe"), a("3", "Market")], segments: [], totalDistanceMeters: 900, totalMinutes: 40, feasible: true, droppedAttractions: [] },
      geometry: [{ lat: 32.07, lng: 34.77 }, { lat: 32.08, lng: 34.78 }],
      input: {}, visitedIds: ["1"], startedAt: Date.now(), savedAt: Date.now(),
    };
    const store = new Map<string, string>([["traike.activeWalk.v1", JSON.stringify(snap)]]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    const bridge = new PlannerBridge();
    const resumeWalk = vi.fn();
    bridge.publish({}, undefined, { resumeWalk } as never);
    const onNavigate = vi.fn();
    render(<HomeView greetingName={null} lang="en" bridge={bridge} walkLive={false} signedIn={false} onNavigate={onNavigate} />);
    // Round 58: 1 of 3 stops reached, so the next stop is the second one; the illustration is decoration only.
    expect(screen.getByText("Next stop")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Cafe" })).toBeTruthy();
    expect(document.querySelector(".r58-coast")?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Continue walk/ }));
    expect(resumeWalk).toHaveBeenCalled();
    expect(onNavigate).toHaveBeenLastCalledWith("walk");
    vi.unstubAllGlobals();
  });

  it("gives the last saved walk the same big card as the round 58 design: first stop, totals, and Start walk", async () => {
    const stop = (name: string, lng: number) => ({ name, category: "landmark", lat: 32.52, lng });
    const walk: SavedWalk = {
      id: "w1", title: "Binyamina quarry", status: "saved", areaLabel: null, start: { lat: 32.52, lng: 34.94 }, totalMin: 174, distanceM: 5300,
      stops: [stop("Quarry", 34.95), stop("Square", 34.96)], params: {}, visibility: "private", createdAt: "2026-12-08T10:00:00Z", completedAt: null,
    };
    vi.mocked(withWalkClient).mockResolvedValueOnce([walk]);
    const bridge = new PlannerBridge();
    const walkAgain = vi.fn();
    bridge.publish({}, undefined, { walkAgain } as never);
    render(<HomeView greetingName={null} lang="en" bridge={bridge} walkLive={false} signedIn onNavigate={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Quarry" })).toBeTruthy();
    expect(screen.getByText("Next stop")).toBeTruthy();
    expect(screen.getByText("5.3")).toBeTruthy();
    expect(screen.getByText("174")).toBeTruthy();
    expect(screen.queryByText("Where to today?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start walk" }));
    expect(walkAgain).toHaveBeenCalledWith(walk);
    expect(screen.getByRole("button", { name: "Plan a new walk" })).toBeTruthy();
  });
});

describe("Route thumbnail", () => {
  it("draws a line from the route points, and is a bare square without them", () => {
    const { container } = render(<RouteThumb geometry={[{ lat: 32, lng: 34 }, { lat: 32.01, lng: 34.01 }, { lat: 32.02, lng: 34 }]} />);
    expect(container.querySelector("path")?.getAttribute("d")).toMatch(/^M/);
    cleanup();
    const bare = render(<RouteThumb geometry={null} />);
    expect(bare.container.querySelector("path")).toBeNull();
  });
});

describe("Home pictures", () => {
  it("ships the wide picture big enough to stay sharp and small enough to load", () => {
    // Read the JPEG's frame header: no image library needed.
    const size = (file: string) => {
      const b = readFileSync(`public/images/traike/${file}`);
      for (let i = 2; i < b.length; ) {
        const marker = b[i + 1];
        if (marker >= 0xc0 && marker <= 0xc2) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
        i += 2 + b.readUInt16BE(i + 2);
      }
      throw new Error(`no frame header in ${file}`);
    };
    const wide = size("home-forest-wide.jpg");
    expect(wide.w).toBeGreaterThanOrEqual(2880);
    expect(wide.w / wide.h).toBeGreaterThanOrEqual(2.3);
    expect(size("home-forest.jpg")).toEqual({ w: 1000, h: 1500 });
    for (const f of ["home-forest-wide.jpg", "home-forest-forward.jpg"]) {
      expect(statSync(`public/images/traike/${f}`).size).toBeLessThanOrEqual(450 * 1024);
    }
  });
});
