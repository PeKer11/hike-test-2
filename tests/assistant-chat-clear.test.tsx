import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ chatId: "c1", reply: "Here is an idea", state: { candidates: [], params: {} } }))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The Clear button lives in the full-screen chat's menu; on the plan screen "Start over" is a row under More.
const openMenu = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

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

describe("clear button", () => {
  it("is not offered with nothing to clear", () => {
    render(<AssistantChat {...props} onClear={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("empties the thread and tells the planner to clear the walk", async () => {
    const onClear = vi.fn();
    render(<AssistantChat {...props} fullScreen onFullScreenChange={vi.fn()} onClear={onClear} />);
    fireEvent.change(screen.getByPlaceholderText(/Habima|coffee by the sea|Change the walk/), { target: { value: "cafe near the sea" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Here is an idea");

    openMenu("More");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));

    expect(screen.queryByText("Here is an idea")).toBeNull();
    expect(screen.queryByText("cafe near the sea")).toBeNull();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("is offered for a built route alone, in Hebrew, and not during a walk", () => {
    const { rerender } = render(<AssistantChat {...props} lang="he" walkReady fullScreen onFullScreenChange={vi.fn()} onClear={vi.fn()} />);
    openMenu("עוד אפשרויות");
    expect(screen.getByRole("button", { name: "ניקוי" })).toBeTruthy();
    // Mid-walk, clearing would end the walk: End walk is the way to do that.
    rerender(<AssistantChat {...props} lang="he" walkReady walking onClear={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "ניקוי" })).toBeNull();
  });
});
