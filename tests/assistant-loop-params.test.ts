import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { EMPTY_STATE } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { runTool } from "@/lib/assistant/tools";

const set = (args: object, st = EMPTY_STATE) => runTool("set_walk_params", JSON.stringify(args), st);

describe("a loop implies no retracing", () => {
  it("end_distance_km 0 alone turns no_repeat on", async () => {
    const r = await set({ end_distance_km: 0 });
    expect(r.state.params.endDistanceKm).toBe(0);
    expect(r.state.params.noRepeat).toBe(true);
  });

  it("an explicit 'retracing is fine' wins", async () => {
    const r = await set({ end_distance_km: 0, no_repeat: false });
    expect(r.state.params.noRepeat).toBe(false);
  });

  it("clearing the loop also clears the no_repeat it implied", async () => {
    const loop = await set({ end_distance_km: 0 });
    const r = await set({ clear: ["loop"] }, loop.state);
    expect(r.state.params.endDistanceKm).toBeUndefined();
    expect(r.state.params.noRepeat).toBeUndefined();
  });

  it("clearing the loop keeps a no_repeat the walker asked for", async () => {
    const loop = await set({ end_distance_km: 0, no_repeat: true });
    const r = await set({ clear: ["loop"] }, loop.state);
    expect(r.state.params.noRepeat).toBe(true);
  });

  it("the implied flag survives a stored round trip", async () => {
    const loop = await set({ end_distance_km: 0 });
    const r = await set({ clear: ["loop"] }, asState(JSON.parse(JSON.stringify(loop.state))));
    expect(r.state.params.noRepeat).toBeUndefined();
  });
});
