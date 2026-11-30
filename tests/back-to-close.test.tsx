import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useBackToClose } from "@/lib/hooks/useBackToClose";

function Layer({ open, onClose, name }: { open: boolean; onClose: () => void; name: string }) {
  useBackToClose(open, onClose, name);
  return null;
}
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

beforeEach(() => window.history.replaceState(null, ""));
afterEach(async () => {
  cleanup();
  await tick();
});

describe("Back closes one layer at a time", () => {
  it("a layer inside another: one Back closes only the inner one", async () => {
    const outer = vi.fn();
    const inner = vi.fn();
    const view = render(<><Layer name="outer" open onClose={outer} /><Layer name="inner" open={false} onClose={inner} /></>);
    view.rerender(<><Layer name="outer" open onClose={outer} /><Layer name="inner" open onClose={inner} /></>);
    window.history.back();
    await tick();
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    view.rerender(<><Layer name="outer" open onClose={outer} /><Layer name="inner" open={false} onClose={inner} /></>);
    window.history.back();
    await tick();
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it("both closed from inside at once: both entries are dropped in one step", async () => {
    const go = vi.spyOn(window.history, "go");
    const view = render(<><Layer name="outer" open onClose={vi.fn()} /><Layer name="inner" open onClose={vi.fn()} /></>);
    view.rerender(<><Layer name="outer" open={false} onClose={vi.fn()} /><Layer name="inner" open={false} onClose={vi.fn()} /></>);
    await tick();
    expect(go).toHaveBeenCalledWith(-2);
    expect(window.history.state).toBeNull();
    go.mockRestore();
  });
});
