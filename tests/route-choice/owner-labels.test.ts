import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: "owner-1" as string | null,
  selects: [] as Array<{ table: string; eq: unknown[] }>,
  updates: [] as Array<{ table: string; value: unknown; eq: unknown[] }>,
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      const eq: unknown[] = [];
      const chain = {
        select: () => chain,
        eq: (c: string, v: unknown) => (eq.push([c, v]), chain),
        order: () => chain,
        limit: async () => (db.selects.push({ table, eq }), { data: [{ id: "r1" }], error: null }),
        update: (value: unknown) => {
          const u = { table, value, eq: [] as unknown[] };
          db.updates.push(u);
          const upd = { eq: (c: string, v: unknown) => (u.eq.push([c, v]), u.eq.length >= 2 ? Promise.resolve({ error: null }) : upd) };
          return upd;
        },
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null } }) } }),
}));

import { GET, POST } from "@/app/api/owner/route-labels/route";
import { isLabelOwner, ownerPick, splitHeldOut, validPick } from "@/lib/route-choice/owner-labels";

const ID = "0f0e0d0c-0b0a-4909-8807-060504030201";
const post = (body: unknown) => POST(new Request("http://x/api/owner/route-labels", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  db.user = "owner-1";
  db.selects.length = 0;
  db.updates.length = 0;
  vi.stubEnv("ROUTE_OWNER_LABELS", "1");
  vi.stubEnv("LLM_OWNER_USER_IDS", "owner-1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
});
afterEach(() => vi.unstubAllEnvs());

describe("owner labels", () => {
  it("only the owner, and only with the flag", () => {
    const env = { ROUTE_OWNER_LABELS: "1", LLM_OWNER_USER_IDS: "a, b" };
    expect(isLabelOwner("b", env)).toBe(true);
    expect(isLabelOwner("c", env)).toBe(false);
    expect(isLabelOwner(undefined, env)).toBe(false);
    expect(isLabelOwner("b", { ...env, ROUTE_OWNER_LABELS: undefined })).toBe(false);
  });

  it("the newest 30% are held out", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ created_at: `2026-12-${String(10 + i).padStart(2, "0")}` }));
    const { train, heldOut } = splitHeldOut([...rows].reverse());
    expect(heldOut.map((r) => r.created_at)).toEqual(["2026-12-17", "2026-12-18", "2026-12-19"]);
    expect(train).toHaveLength(7);
  });

  it("picks are a known label or same", () => {
    expect(["A", "Dcomfort", "same"].every(validPick)).toBe(true);
    expect(validPick("X")).toBe(false);
    expect(ownerPick("owner:B")).toBe("B");
    expect(ownerPick("finished")).toBeNull();
  });

  it("API: 404 for anyone but the owner; the owner sees only his own rows", async () => {
    expect((await GET()).status).toBe(200);
    expect(db.selects[0]).toEqual({ table: "route_choice_events", eq: [["user_id", "owner-1"]] });
    db.user = "someone";
    expect((await GET()).status).toBe(404);
    expect((await post({ id: ID, pick: "A" })).status).toBe(404);
    db.user = null;
    expect((await GET()).status).toBe(404);
    db.user = "owner-1";
    vi.stubEnv("ROUTE_OWNER_LABELS", "0");
    expect((await GET()).status).toBe(404);
  });

  it("API: saves a valid pick on the owner's own row only", async () => {
    expect((await post({ id: ID, pick: "nope" })).status).toBe(400);
    expect((await post({ id: "1; drop", pick: "A" })).status).toBe(400);
    expect((await post({ id: ID, pick: "B" })).status).toBe(204);
    expect(db.updates).toEqual([{ table: "route_choice_events", value: { outcome: "owner:B" }, eq: [["id", ID], ["user_id", "owner-1"]] }]);
  });
});
