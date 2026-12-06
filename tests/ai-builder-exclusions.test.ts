import { describe, expect, it, vi } from "vitest";

import { AiBuildRefusedError, runAiBuild } from "@/lib/ai-builder/run";

const choice = { provider: "openai", model: "m" } as never;
const at = (id: string, category: "park" | "food") => ({ id, name: id, coordinates: { lat: 32.07, lng: 34.78 }, category, avgVisitMinutes: 25, tags: {} });
const base = { origin: { lat: 32.07, lng: 34.78 }, reason: "test", params: { timeMinutes: 60 }, keep: [at("garden", "park"), at("cafe", "food")], pinnedIds: [], visitedIds: [] };
const build = (ids: string[]) => ({ content: null, inTok: 1, outTok: 1, toolCalls: [{ id: "t", type: "function", function: { name: "build_walk", arguments: JSON.stringify({ stop_ids: ids }) } }] });

describe("runAiBuild exclusions (P0-1)", () => {
  it("refuses a walk with a stop of a kind the walker said no to", async () => {
    const call = vi.fn().mockResolvedValue(build(["k1"]));
    await expect(runAiBuild({ ...base, excludeCategories: ["park"] }, choice, undefined, call as never)).rejects.toBeInstanceOf(AiBuildRefusedError);
    const toolReply = call.mock.calls[1][0].messages.find((m: { role: string }) => m.role === "tool");
    expect(toolReply.content).toMatch(/said no to k1 \(park\)/);
  });

  it("refuses an excluded place id even when its kind is allowed", async () => {
    const call = vi.fn().mockResolvedValue(build(["k2"]));
    await expect(runAiBuild({ ...base, excludePlaceIds: ["cafe"] }, choice, undefined, call as never)).rejects.toBeInstanceOf(AiBuildRefusedError);
  });
});
