import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "eq", "delete"]) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => void) => resolve({ data: [] });
  return { createClient: () => ({ from: () => chain }) };
});

import { AssistantChat } from "@/components/assistant/AssistantChat";
import { ThinkingDots } from "@/components/ui/ThinkingDots";
import { WalkChatBox } from "@/components/walk/WalkChatBox";
import type { WalkChat } from "@/lib/hooks/useWalkChat";

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn();
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ThinkingDots", () => {
  it("is a status with the label for screen readers and three hidden dots", () => {
    render(<ThinkingDots label="Thinking…" />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Thinking…");
    expect(screen.getByText("Thinking…").className).toContain("sr-only");
    const dots = status.querySelectorAll('[aria-hidden="true"]');
    expect(dots).toHaveLength(3);
    for (const d of dots) {
      expect(d.className).toContain("motion-safe:animate-[tk-dot-bounce_1.2s_ease-in-out_infinite]");
      expect(d.className).toContain("motion-reduce:animate-none");
    }
    expect(dots[1].className).toContain("[animation-delay:0.15s]");
    expect(dots[2].className).toContain("[animation-delay:0.3s]");
  });

  it("carries the Hebrew label", () => {
    render(<ThinkingDots label="חושב…" />);
    expect(screen.getByRole("status").textContent).toBe("חושב…");
  });
});

describe("dots in the chats while waiting", () => {
  it("walk chat shows them in the app bubble for the thinking message", () => {
    const chat = { messages: [{ id: 1, role: "app", text: "חושב…", actions: [] }], pending: true, llmUsed: 0, send: vi.fn(), openTick: 0, openWith: vi.fn(), runAction: vi.fn(), decline: vi.fn(), repair: vi.fn(), approveOver: vi.fn(), retryPreview: vi.fn(), settle: vi.fn(), reset: vi.fn(), propose: vi.fn() } as unknown as WalkChat;
    render(<WalkChatBox chat={chat} lang="he" />);
    fireEvent.click(screen.getByRole("button", { name: /שאל/ }));
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("חושב…");
    // Round 59: the app's answer is a line with the spark, not a bubble.
    expect(status.closest(".r59-answer")).not.toBeNull();
    expect(status.querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  });

  it("assistant chat shows them while the reply is pending", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<AssistantChat origin={{ lat: 32.08, lng: 34.78 }} isBuilding={false} onPlacesChange={vi.fn()} onBuild={vi.fn()} onFocusPlace={vi.fn()} walkReady={false} onStart={vi.fn()} onSetOrigin={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText(/Habima|coffee by the sea|Change the walk/), { target: { value: "cafe" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Thinking…");
    expect(status.querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  });
});
