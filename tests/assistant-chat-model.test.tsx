import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "eq", "delete"]) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => void) => resolve({ data: [] });
  return { createClient: () => ({ from: () => chain }) };
});

import { AssistantChat } from "@/components/assistant/AssistantChat";

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn();
  const store = new Map<string, string>([["traike.assistantDefaults.v1", JSON.stringify({ model: "advanced", depth: "deep" })]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = {
  origin: { lat: 32.08, lng: 34.78 },
  isBuilding: false,
  onPlacesChange: vi.fn(),
  onBuild: vi.fn(),
  onFocusPlace: vi.fn(),
  walkReady: false,
  onStart: vi.fn(),
  onSetOrigin: vi.fn(),
};

describe("the chat sends the saved model choice", () => {
  it("model and depth go in the request body", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ code: "llm_unavailable", error: "x" }), { status: 502 }));
    vi.stubGlobal("fetch", fetchFn);
    render(<AssistantChat {...props} />);
    fireEvent.change(screen.getByPlaceholderText(/Habima|coffee by the sea|Change the walk/), { target: { value: "cafe" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(fetchFn.mock.calls.some((c) => String((c as unknown[])[0]).endsWith("/api/assistant"))).toBe(true));
    const call = fetchFn.mock.calls.find((c) => String((c as unknown[])[0]).endsWith("/api/assistant")) as unknown as [string, { body: string }];
    expect(JSON.parse(call[1].body)).toMatchObject({ model: "advanced", depth: "deep" });
  });

  // The live database had no focus column, so the focus endpoint said "not available" and the chips never showed.
  it("the model chips show even when the remembered-focus endpoint is not available", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ types: [], strict: false, available: false }), { status: 200 })));
    render(<AssistantChat {...props} />);
    fireEvent.click(screen.getByTestId("more-open"));
    fireEvent.click(await screen.findByTestId("more-model"));
    expect(await screen.findByTestId("model-settings")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Advanced" })).toBeTruthy();
  });
});

// Twice the choice was not found behind Preferences: it now sits by the message box.
describe("the model choice by the message box", () => {
  it("shows the current choice without opening Preferences, and a tap there changes it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ types: [], strict: false, available: false }), { status: 200 })));
    render(<AssistantChat {...props} />);
    // Round 58: the model lives in the + sheet as a row that shows the current choice; a tap opens the Model sheet.
    fireEvent.click(screen.getByTestId("more-open"));
    const row = await screen.findByTestId("more-model");
    expect(row.textContent).toContain("Advanced, Deep");
    expect(screen.queryByTestId("model-settings")).toBeNull();
    fireEvent.click(row);
    expect(screen.getByTestId("model-settings")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Regular" }));
    fireEvent.click(screen.getByRole("button", { name: "Fast" }));
    expect(screen.getByTestId("more-model").textContent).toContain("Regular, Fast");
    expect(JSON.parse(localStorage.getItem("traike.assistantDefaults.v1") ?? "{}")).toMatchObject({ model: "regular", depth: "fast" });
  });

  it("the + sheet shows the model as a row and Preferences as a link, with no model chips in it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ types: [], strict: false, available: false }), { status: 200 })));
    render(<AssistantChat {...props} />);
    fireEvent.click(screen.getByTestId("more-open"));
    expect(await screen.findByTestId("more-model")).toBeTruthy();
    expect(screen.getByTestId("more-prefs")).toBeTruthy();
    expect(screen.queryByTestId("model-settings")).toBeNull();
  });
});
