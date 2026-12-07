import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RouteTasteSection } from "@/components/RouteTasteSection";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const serve = (body: unknown) => {
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(body)));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const learned = { show: true, top: [{ feature: "share_museum", text: "more museum places", he: "יותר מוזיאונים" }, { feature: "km", text: "shorter walks", he: "הליכות קצרות יותר" }] };

describe("What the app learned about your walks", () => {
  it("hidden entirely when the server says not to show it (ranker off, guest, fewer than 5 events)", async () => {
    const fetch = serve({ show: false });
    const { container } = render(<RouteTasteSection />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/route-taste"));
    await new Promise((r) => setTimeout(r, 0));
    expect(container.innerHTML).toBe("");
  });
  it("shows the strongest learned preferences in plain words, English and Hebrew", async () => {
    serve(learned);
    render(<RouteTasteSection />);
    expect(await screen.findByText("What the app learned about your walks")).toBeTruthy();
    expect(screen.getByText("more museum places")).toBeTruthy();
    cleanup();
    serve(learned);
    render(<RouteTasteSection lang="he" />);
    expect(await screen.findByText("מה האפליקציה למדה על ההליכות שלך")).toBeTruthy();
    expect(screen.getByText("יותר מוזיאונים")).toBeTruthy();
  });
  it("Reset deletes the learned row and hides the list", async () => {
    const fetch = serve(learned);
    render(<RouteTasteSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Reset" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/route-taste", { method: "DELETE" }));
    await waitFor(() => expect(screen.queryByText("more museum places")).toBeNull());
    expect(screen.getByText("Reset. The app starts again from your settings.")).toBeTruthy();
  });
});
