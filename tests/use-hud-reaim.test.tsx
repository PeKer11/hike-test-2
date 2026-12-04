import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REAIM_SETTLE_MS, useHudReaim } from "@/lib/hooks/useHudReaim";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(enabled = true) {
  const host = document.createElement("div");
  const map = document.createElement("div");
  host.appendChild(map);
  document.body.appendChild(host);
  host.style.setProperty("--hud-h", "200px");
  const onChange = vi.fn();
  const hook = renderHook((p: { on: boolean }) => useHudReaim(map, p.on, onChange), { initialProps: { on: enabled } });
  return { host, onChange, ...hook };
}
const flush = async () => act(async () => void (await Promise.resolve()));

describe("useHudReaim", () => {
  it("fires once, after the sheet settles, when --hud-h changes", async () => {
    const { host, onChange } = setup();
    host.style.setProperty("--hud-h", "320px");
    await flush();
    expect(onChange).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(REAIM_SETTLE_MS));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the value is the same, or when not following", async () => {
    const a = setup();
    a.host.style.setProperty("--hud-h", "200px");
    await flush();
    act(() => void vi.advanceTimersByTime(REAIM_SETTLE_MS));
    expect(a.onChange).not.toHaveBeenCalled();
    const b = setup(false);
    b.host.style.setProperty("--hud-h", "320px");
    await flush();
    act(() => void vi.advanceTimersByTime(REAIM_SETTLE_MS));
    expect(b.onChange).not.toHaveBeenCalled();
  });
});
