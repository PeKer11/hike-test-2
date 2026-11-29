/** R6-4: one memory note for both chats: facts first, then places already walked (90 days, at most 30). */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/preferences/fact-store", () => ({
  getStandingFacts: async () => [{ id: "f1", text: "צמחוני", key: "צמחוני", importance: 3, occurrenceCount: 3, lastSeenAt: Date.now() }],
}));

import { buildMemoryNote } from "@/lib/preferences/memory-note";

const NOW = new Date("2026-11-29T10:00:00Z");
const day = 86_400_000;
const client = (rows: unknown[] | null, error: { code: string } | null = null, consent = "granted") => ({
  from: (table: string) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "gte"]) c[m] = () => c;
    c.maybeSingle = async () => ({ data: table === "profiles" ? { learning_consent: consent } : null, error: null });
    c.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error });
    return c;
  },
});

describe("buildMemoryNote", () => {
  it("lists facts, then up to 30 places walked in the last 90 days, by label; Google rows feed avoid only", async () => {
    const rows = [
      ...Array.from({ length: 34 }, (_, i) => ({ id: `a${i}`, source: "area", place_ref: `p${i}`, label: `מקום ${i}`, walked_on: null, created_at: new Date(NOW.getTime() - i * day).toISOString() })),
      { id: "old", source: "area", place_ref: "old", label: "ישן מאוד", walked_on: null, created_at: new Date(NOW.getTime() - 120 * day).toISOString() },
      { id: "g", source: "google", place_ref: "ChIJ9", label: null, walked_on: null, created_at: NOW.toISOString() },
    ];
    const m = await buildMemoryNote(client(rows) as never, "u1", NOW);
    expect(m.note.indexOf("צמחוני")).toBeGreaterThan(-1);
    expect(m.note.indexOf("צמחוני")).toBeLessThan(m.note.indexOf("Already walked"));
    expect(m.note).not.toContain("ישן מאוד");
    expect((m.note.match(/מקום \d+/g) ?? []).length).toBe(30);
    expect(m.avoidPlaceIds).toEqual(["ChIJ9"]);
  });

  it("a missing table reads as nothing walked: the chat never breaks", async () => {
    const m = await buildMemoryNote(client(null, { code: "42P01" }) as never, "u1", NOW);
    expect(m.note).toContain("צמחוני");
    expect(m.note).not.toContain("Already walked");
    expect(m.avoidPlaceIds).toEqual([]);
  });

  it("with learning declined, walked places are neither read into the chat nor used to hide places (review S11)", async () => {
    const rows = [{ id: "g", source: "google", place_ref: "ChIJ9", label: null, walked_on: null, created_at: NOW.toISOString() }, { id: "a", source: "area", place_ref: "x", label: "גן מאיר", walked_on: null, created_at: NOW.toISOString() }];
    const m = await buildMemoryNote(client(rows, null, "declined") as never, "u1", NOW);
    expect(m.note).not.toContain("גן מאיר");
    expect(m.avoidPlaceIds).toEqual([]);
    expect(m.walked).toEqual([]);
    expect(m.note).toContain("צמחוני");
  });
});
