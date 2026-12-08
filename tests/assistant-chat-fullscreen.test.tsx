// Full-screen chat is a CSS switch in place: nothing remounts, Back closes it, and the page is not scrolled under it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: [] }) }), eq: () => ({ order: () => ({ limit: async () => ({ data: [] }) }), maybeSingle: async () => ({ data: null }) }) }) }) }),
}));

const { AssistantChat } = await import("@/components/assistant/AssistantChat");

function Host() {
  const [full, setFull] = useState(false);
  return <AssistantChat lang="he" origin={null} isBuilding={false} onPlacesChange={() => {}} onBuild={() => {}} onFocusPlace={() => {}} walkReady={false} onStart={() => {}} onSetOrigin={() => {}} fullScreen={full} onFullScreenChange={setFull} />;
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What a real Back does: the browser is on the older entry first, and only then says so. */
const pressBack = () => {
  window.history.replaceState(null, "");
  window.dispatchEvent(new PopStateEvent("popstate"));
};

describe("full-screen chat", () => {
  it("opens and closes in place, keeping the same box and the draft", async () => {
    const push = vi.spyOn(window.history, "pushState");
    render(<Host />);
    await act(async () => {});
    const box = screen.getByTestId("assistant-chat-box");
    const input = box.querySelector("textarea")!;
    fireEvent.change(input, { target: { value: "טיוטה" } });
    fireEvent.click(screen.getByTestId("more-open"));
    fireEvent.click((await screen.findByRole("button", { name: "צ׳אט במסך מלא" })));
    const dialog = screen.getAllByRole("dialog").find((d) => d.classList.contains("tk-chat-full"))!;
    expect(dialog.classList.contains("tk-chat-full")).toBe(true);
    expect(screen.getByTestId("assistant-chat-box")).toBe(box);
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ traikeChatFull: true }), "");
    const exit = screen.getByRole("button", { name: "יציאה ממסך מלא" });
    // Full screen has its own slim header (like the walk chat); the exit is there and the start picker is folded away.
    expect(screen.getByTestId("chat-full-header").contains(exit)).toBe(true);
    expect(box.contains(exit)).toBe(false);
    fireEvent.click(exit);
    expect(screen.queryAllByRole("dialog").some((d) => d.classList.contains("tk-chat-full"))).toBe(false);
    expect(screen.getByTestId("assistant-chat-box")).toBe(box);
    expect(input.value).toBe("טיוטה");
  });

  it("the phone's Back button and Escape both close it", async () => {
    render(<Host />);
    await act(async () => {});
    for (const close of [pressBack, () => fireEvent.keyDown(window, { key: "Escape" })]) {
      fireEvent.click(screen.getByTestId("more-open"));
      fireEvent.click((await screen.findByRole("button", { name: "צ׳אט במסך מלא" })));
      await act(async () => void close());
      expect(screen.queryAllByRole("dialog").some((d) => d.classList.contains("tk-chat-full"))).toBe(false);
    }
  });
});
