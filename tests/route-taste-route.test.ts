import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getUser, learnFromEvent, taste } = vi.hoisted(() => ({ getUser: vi.fn(), learnFromEvent: vi.fn(async () => "learned"), taste: { row: null as unknown, deleted: [] as string[] } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "route_taste_weights" ? taste.row : null, error: null }) }) }),
      delete: () => ({ eq: async (_c: string, id: string) => (taste.deleted.push(`${table}:${id}`), { error: null }) }),
    }),
  }),
}));
vi.mock("@/lib/route-choice/learn", async (orig) => ({ ...(await orig<typeof import("@/lib/route-choice/learn")>()), learnFromEvent }));

import { DELETE, GET, POST } from "@/app/api/route-taste/route";
import { FEATURE_NAMES } from "@/lib/route-choice/ranker-features";

const REF = "123e4567-e89b-42d3-a456-426614174000";
const post = (body: unknown) => POST(new Request("http://x/api/route-taste", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  taste.row = null;
  taste.deleted = [];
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

describe("GET/DELETE /api/route-taste (settings section)", () => {
  const mean = FEATURE_NAMES.map((n) => (n === "share_museum" ? 0.8 : 0));
  const row = (n: number, model_version = "v1") => ({ model_version, mean, var: mean.map(() => 0.1), n });
  it("hidden while ROUTE_RANKER is off, even with a learned row", async () => {
    taste.row = row(9);
    expect(await (await GET()).json()).toEqual({ show: false });
  });
  it("with the ranker on: shown only from 5 events, for the walker's own row, in English and Hebrew", async () => {
    vi.stubEnv("ROUTE_RANKER", "shadow");
    taste.row = row(4);
    expect(await (await GET()).json()).toEqual({ show: false });
    taste.row = row(5);
    const body = await (await GET()).json();
    expect(body.show).toBe(true);
    expect(body.top[0]).toMatchObject({ feature: "share_museum", text: "more museum places" });
    expect(body.top[0].he).toMatch(/מוזיאונים/);
    taste.row = row(9, "v0");
    expect(await (await GET()).json()).toEqual({ show: false });
    getUser.mockResolvedValue({ data: { user: null } });
    expect(await (await GET()).json()).toEqual({ show: false });
  });
  it("Reset deletes the walker's own row (their own delete policy)", async () => {
    expect((await DELETE()).status).toBe(204);
    expect(taste.deleted).toEqual(["route_taste_weights:u1"]);
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await DELETE()).status).toBe(401);
  });
});
