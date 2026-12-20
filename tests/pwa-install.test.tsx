import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InstallApp } from "@/components/pwa/InstallApp";
import { installMode } from "@/lib/pwa/install";

type W = Window & { __tkInstall?: unknown; __tkInstalled?: boolean };

describe("installMode", () => {
  const base = { standalone: false, installed: false, hasPrompt: false, ios: false };
  it("hides the button inside the installed app", () => {
    expect(installMode({ ...base, standalone: true, hasPrompt: true })).toBe("installed");
    expect(installMode({ ...base, installed: true })).toBe("installed");
  });
  it("uses the browser's dialog when it offered one, else explains the steps", () => {
    expect(installMode({ ...base, hasPrompt: true, ios: true })).toBe("prompt");
    expect(installMode({ ...base, ios: true })).toBe("ios");
    expect(installMode(base)).toBe("manual");
  });
});

describe("InstallApp", () => {
  afterEach(() => {
    cleanup();
    delete (window as W).__tkInstall;
    delete (window as W).__tkInstalled;
  });

  it("opens the browser's install dialog once, then hides after the install", async () => {
    const prompt = vi.fn(async () => {});
    (window as W).__tkInstall = { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) };
    render(<InstallApp lang="he" />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("install-app"));
    });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("install-app")).toBeNull();
  });

  it("without the browser's offer, shows how to add it to the home screen", async () => {
    render(<InstallApp lang="en" />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("install-app"));
    });
    expect(screen.getByTestId("install-help").textContent).toMatch(/Add to Home screen/);
  });

  it("picks up an offer that arrives after the page mounted", async () => {
    render(<InstallApp lang="en" />);
    const prompt = vi.fn(async () => {});
    await act(async () => {
      (window as W).__tkInstall = { prompt, userChoice: Promise.resolve({ outcome: "dismissed" }) };
      window.dispatchEvent(new Event("tk-install"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("install-app"));
    });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("install-app")).toBeTruthy();
  });
});
