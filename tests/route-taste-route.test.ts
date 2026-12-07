import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getUser, learnFromEvent } = vi.hoisted(() => ({ getUser: vi.fn(), learnFromEvent: vi.fn(async () => "learned") }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock("@/lib/route-choice/learn", async (orig) => ({ ...(await orig<typeof import("@/lib/route-choice/learn")>()), learnFromEvent }));

import { POST } from "@/app/api/route-taste/route";

const REF = "123e4567-e89b-42d3-a456-426614174000";
const post = (body: unknown) => POST(new Request("http://x/api/route-taste", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/route-taste (learning events)", () => {
  it("flag off (default): nothing is read or learned", async () => {
    const res = await post({ ref: REF, kind: "finished" });
    expect(res.status).toBe(204);
    expect(learnFromEvent).not.toHaveBeenCalled();
  });
  it("flag on: a signed-in walker's signal on their own build is learned (consent is checked inside)", async () => {
    vi.stubEnv("ROUTE_TASTE_LEARN", "1");
    expect((await post({ ref: REF, kind: "dropped" })).status).toBe(204);
    expect(learnFromEvent).toHaveBeenCalledWith("u1", REF, "dropped");
  });
  it("refuses guests, unknown kinds and a ref that is not an id", async () => {
    vi.stubEnv("ROUTE_TASTE_LEARN", "1");
    expect((await post({ ref: REF, kind: "thumb" })).status).toBe(400);
    expect((await post({ ref: "x; drop", kind: "finished" })).status).toBe(400);
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await post({ ref: REF, kind: "finished" })).status).toBe(401);
    expect(learnFromEvent).not.toHaveBeenCalled();
  });
});
