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
  const store = new Map<string, string>();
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

describe("Plan composer (round 35)", () => {
  it("keeps the more button as a round + with the same action and label", async () => {
    render(<AssistantChat {...props} />);
    const more = screen.getByTestId("more-open");
    expect(more.getAttribute("aria-label")).toBe("More");
    expect(more.className).toContain("tk-plus");
    fireEvent.click(more);
    expect(await screen.findByRole("button", { name: "Preferences and walk settings" })).toBeTruthy();
  });

  it("send is disabled while empty and live with text (no dictation here, so it stays in place of the mic)", async () => {
    render(<AssistantChat {...props} />);
    await waitFor(() => expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(false));
    expect((document.querySelector(".tk-send-round") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "coffee" } });
    const send = document.querySelector(".tk-send-round") as HTMLButtonElement;
    expect(send).toBeTruthy();
    expect(send.disabled).toBe(false);
    expect(send.getAttribute("aria-label")).toBe("Send");
  });
});
