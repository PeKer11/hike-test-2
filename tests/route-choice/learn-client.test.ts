import { afterEach, describe, expect, it, vi } from "vitest";

import { sendTasteEvent } from "@/lib/route-choice/learn-client";

afterEach(() => vi.unstubAllGlobals());

describe("sendTasteEvent", () => {
  it("sends nothing without a build id (flag off: the server never gives one)", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    sendTasteEvent(null, "finished");
    sendTasteEvent(undefined, "dropped");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sends only the id and the kind", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    sendTasteEvent("ref-1", "comfort_revert");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/route-taste");
    expect(JSON.parse(String(init.body))).toEqual({ ref: "ref-1", kind: "comfort_revert" });
  });
});
