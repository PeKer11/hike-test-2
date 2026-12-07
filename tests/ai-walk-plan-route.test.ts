import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { getUser, runMeteredTurn, runAiBuild, from } = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { attraction_focus: ["nature_parks", "bogus"], attraction_focus_strict: false }, error: null }) }) }) })),
  runMeteredTurn: vi.fn(async (_ctx: unknown, _tier: unknown, fn: (c: unknown, e: unknown) => Promise<{ value: unknown }>) => (await fn({ model: "m" }, undefined)).value),
  runAiBuild: vi.fn(async (..._args: unknown[]) => ({ stops: [], ordered: true, summary: "", billedMicros: 1, params: {} })),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser }, from }) }));
vi.mock("@/lib/llm/llm-client", () => ({ runMeteredTurn }));
vi.mock("@/lib/ai-builder/run", () => ({ runAiBuild, AiBuildRefusedError: class extends Error {} }));
vi.mock("@/lib/api/places-quota", () => ({ createPlacesGate: () => ({ take: async () => true }), placesDailyCap: () => 80 }));

import { POST } from "@/app/api/ai-walk-plan/route";
import { aiBuildUserRateLimiter } from "@/lib/api/rate-limit";

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://x/api/ai-walk-plan", { method: "POST", body: JSON.stringify(body), headers }));
const at = (id: string, name = id) => ({ id, name, coordinates: { lat: 1, lng: 1 }, category: "park", avgVisitMinutes: 20, tags: {} });

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
});

describe("POST /api/ai-walk-plan", () => {
  it("keeps the step-free rules the walker set", async () => {
    await post({ origin: { lat: 32, lng: 34 }, routeRules: { access: "wheelchair", maxGradePct: 6 } });
    const req = (runAiBuild.mock.calls[0] as unknown as [{ params: Record<string, unknown> }])[0];
    expect(req.params.access).toBe("wheelchair");
    expect(req.params.maxGradePct).toBe(6);
  });

  it("drops an access value that is not a real one, and a silly grade", async () => {
    await post({ origin: { lat: 32, lng: 34 }, routeRules: { access: "jetpack", maxGradePct: 400 } });
    const req = (runAiBuild.mock.calls[0] as unknown as [{ params: Record<string, unknown> }])[0];
    expect(req.params.access).toBeUndefined();
    expect(req.params.maxGradePct).toBeUndefined();
  });

  it("passes the walker's exclusions to the builder and drops unknown kinds", async () => {
    await post({ origin: { lat: 32, lng: 34 }, excludeCategories: ["park", "<x>"], excludePlaceIds: ["g1", 5] });
    const req = (runAiBuild.mock.calls[0] as unknown as [{ excludeCategories: string[]; excludePlaceIds: string[] }])[0];
    expect(req.excludeCategories).toEqual(["park"]);
    expect(req.excludePlaceIds).toEqual(["g1"]);
  });

  it("a loop request (end distance 0) implies no-repeat; an open walk does not (P0-4)", async () => {
    await post({ origin: { lat: 32, lng: 34 }, maxEndDistanceMeters: 0 });
    await post({ origin: { lat: 32, lng: 34 }, maxEndDistanceMeters: 800 });
    const get = (i: number) => (runAiBuild.mock.calls[i] as unknown as [{ params: Record<string, unknown> }])[0].params.noRepeat;
    expect(get(0)).toBe(true);
    expect(get(1)).toBeUndefined();
  });

  it("profile starting point: tastes from the body (cleaned); attraction_focus read only with ROUTE_RANKER on", async () => {
    await post({ origin: { lat: 32, lng: 34 }, tastes: { park: "more", food: "lots", "<x>": "less" } });
    const off = (runAiBuild.mock.calls[0] as unknown as [{ tastes?: unknown; attractionFocus?: unknown }])[0];
    expect(off.tastes).toEqual({ park: "more" });
    expect(off.attractionFocus).toBeUndefined();
    expect(from).not.toHaveBeenCalled();
    vi.stubEnv("ROUTE_RANKER", "shadow");
    await post({ origin: { lat: 32, lng: 34 } });
    vi.unstubAllEnvs();
    expect((runAiBuild.mock.calls[1] as unknown as [{ attractionFocus?: unknown }])[0].attractionFocus).toEqual(["nature_parks"]);
  });

  it("a build id goes to the builder and back to the app only under ROUTE_TASTE_LEARN", async () => {
    const off = await (await post({ origin: { lat: 32, lng: 34 } })).json();
    expect(off).not.toHaveProperty("choiceRef");
    expect((runAiBuild.mock.calls[0] as unknown[])[6]).toEqual({ userId: "u1" });
    vi.stubEnv("ROUTE_TASTE_LEARN", "1");
    runAiBuild.mockImplementationOnce(async (...args: unknown[]) => ({ stops: [], ordered: true, summary: "", billedMicros: 1, params: {}, choiceRef: (args[6] as { choiceRef: string }).choiceRef }));
    const on = await (await post({ origin: { lat: 32, lng: 34 } })).json();
    vi.unstubAllEnvs();
    expect(on.choiceRef).toMatch(/^[0-9a-f-]{36}$/);
    expect((runAiBuild.mock.calls[1] as unknown[])[6]).toEqual({ userId: "u1", choiceRef: on.choiceRef });
  });

  it("refuses an oversized body with 413", async () => {
    const res = await post({ origin: { lat: 32, lng: 34 } }, { "content-length": "300000" });
    expect(res.status).toBe(413);
    expect(runAiBuild).not.toHaveBeenCalled();
  });

  it("filters out an overlong name, an out-of-range origin and unknown categories", async () => {
    await post({ origin: { lat: 32, lng: 34 }, keep: [at("a", "x".repeat(5_000)), at("b")], preferredCategories: ["food", "<script>"] });
    const req = (runAiBuild.mock.calls[0] as unknown as [{ keep: Array<{ id: string }>; preferredCategories: string[] }])[0];
    expect(req.keep.map((k) => k.id)).toEqual(["b"]);
    expect(req.preferredCategories).toEqual(["food"]);
    expect((await post({ origin: { lat: 999, lng: 34 } })).status).toBe(400);
  });

  it("reserves the build ceiling and takes the per-walker lock", async () => {
    await post({ origin: { lat: 32, lng: 34 } });
    const guard = (runMeteredTurn.mock.calls[0] as unknown[])[4] as { reserveMicros: number; lockKey: string };
    expect(guard.lockKey).toBe("ai-walk-plan:u1");
    expect(guard.reserveMicros).toBeGreaterThan(0);
  });

  it("limits one walker's builds per minute whatever the address", async () => {
    aiBuildUserRateLimiter.reset();
    let last = 200;
    for (let i = 0; i < 5; i += 1) last = (await post({ origin: { lat: 32, lng: 34 } }, { "x-forwarded-for": `9.9.9.${i}` })).status;
    expect(last).toBe(429);
  });
});
