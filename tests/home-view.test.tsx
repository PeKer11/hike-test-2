import { statSync, readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HomeView } from "@/components/shell/HomeView";
import { PlannerBridge } from "@/lib/shell/planner-bridge";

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
  it("offers the plan button in the hero and a way to the walks list", () => {
    const onNavigate = setup();
    fireEvent.click(screen.getByRole("button", { name: /Plan my walk/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("plan");
    fireEvent.click(screen.getByRole("button", { name: /My walks/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("walks");
  });

  it("greets by name when there is one, and never shows an email", () => {
    setup({ greetingName: "Dana" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Dana");
    cleanup();
    setup();
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toMatch(/@/);
  });

  it("has at most four blocks", () => {
    setup();
    // greeting + the walks bar (signed out: no walk to continue, no timeline, no context row)
    expect(document.querySelectorAll("h1, section").length).toBeLessThanOrEqual(4);
  });

  it("speaks Hebrew", () => {
    setup({ lang: "he" });
    expect(screen.getByRole("button", { name: /ההליכות שלי/ })).toBeTruthy();
  });
});

describe("Home look (round 33)", () => {
  it("has no hero photo: the plan strip is the one action block", () => {
    setup();
    expect(document.querySelector("header")).toBeNull();
    expect(document.querySelector("section.r33-strip")).toBeTruthy();
  });

  it("shows the vibe carousel only when signed in, in the approved order", () => {
    setup();
    expect(screen.queryByTestId("home-vibes")).toBeNull();
    cleanup();
    render(<HomeView greetingName={null} lang="he" bridge={new PlannerBridge()} walkLive={false} signedIn onNavigate={vi.fn()} />);
    const banners = [...screen.getByTestId("home-vibes").querySelectorAll("button")].map((b) => b.textContent);
    expect(banners).toEqual(["תצפיות ונוף", "אוכל ושווקים", "אתרי חובה", "טבע ופארקים", "פינות נסתרות"]);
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
