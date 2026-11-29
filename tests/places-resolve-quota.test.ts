/** Re-review SHOULD 3: naming remembered places spends its own small daily quota, not the planner's. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const gates: Array<{ key: string; dailyCap: number }> = [];
vi.mock("@/lib/api/places-quota", () => ({
  createPlacesGate: (o: { key: string; dailyCap: number }) => {
    gates.push(o);
    return { take: async () => true };
  },
  placesDailyCap: () => 80,
}));
vi.mock("@/lib/api/google-places-client", () => ({ getPlaceById: async () => null, categoryOfGooglePlace: () => "other" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));

import { POST } from "@/app/api/places/resolve/route";

const post = (body: unknown) => POST(new Request("http://x/api/places/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
beforeEach(() => void (gates.length = 0));

describe("POST /api/places/resolve", () => {
  it("planning keeps the planner's quota", async () => {
    await post({ ids: ["ChIJ1"] });
    expect(gates[0]).toMatchObject({ key: "places:user:u1", dailyCap: 80 });
  });
  it("the memory panel has a separate, smaller one", async () => {
    await post({ ids: ["ChIJ1"], purpose: "memory" });
    expect(gates[0]).toMatchObject({ key: "places-memory:user:u1", dailyCap: 40 });
  });
});
