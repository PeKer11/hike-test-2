import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MEMORY_TABLES } from "@/app/api/forget-everything/route";
import { loadHistoryDigest } from "@/lib/history/digest-load";

const walkRow = {
  id: "w1", title: "Evening", status: "completed", area_label: "Old Port", start_lat: 1, start_lng: 1, total_min: 50, distance_m: 3000,
  stops: [{ name: "Lighthouse", category: "landmark", lat: 1, lng: 1 }, { name: "Pier", category: "park", lat: 1, lng: 1 }],
  params: {}, visibility: "private", created_at: "2026-11-20T10:00:00Z", completed_at: null,
};
function fake(consent: string, tables: string[]) {
  return {
    from: (table: string) => {
      tables.push(table);
      const rows: Record<string, unknown[]> = {
        saved_walks: [walkRow],
        walk_runs: [{ id: "r1", walk_id: "w1", started_at: "2026-11-20T10:00:00Z", finished_at: null, minutes: 40, distance_m: 2500, last_stop_index: 1 }],
        attraction_feedback: [{ signal: "upvote", poi_name: "Rose Garden" }, { signal: "downvote", poi_name: "Noisy Square" }],
      };
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "not", "order", "limit"]) c[m] = () => c;
      c.maybeSingle = async () => ({ data: table === "profiles" ? { learning_consent: consent } : null, error: null });
      c.then = (resolve: (v: unknown) => void) => resolve({ data: rows[table] ?? null, error: null });
      return c;
    },
  };
}

describe("history digest and learning consent (D2)", () => {
  it("with consent granted it reads the history", async () => {
    const text = await loadHistoryDigest(fake("granted", []) as never, "u1");
    expect(text).toContain("Old Port");
    expect(text).toContain("1 of 2 stops reached");
    expect(text).toContain("Liked: Rose Garden");
    expect(text).toContain("Disliked: Noisy Square");
    expect(text).toContain("Skipped (planned, probably not reached; not a dislike): Pier");
  });

  it("with learning declined (or unknown) nothing is read and nothing is sent", async () => {
    for (const consent of ["declined", "unset"]) {
      const tables: string[] = [];
      expect(await loadHistoryDigest(fake(consent, tables) as never, "u1")).toBe("");
      expect(tables).toEqual(["profiles"]);
    }
  });

  it("every table the digest reads is cleared by Forget everything", () => {
    for (const t of ["saved_walks", "walk_runs", "attraction_feedback"]) expect(MEMORY_TABLES).toContain(t);
  });
});

describe("history digest without walked_places or walk_runs (D3, D4)", () => {
  it("works when walk_runs is missing, and never reads walked_places (Google places keep no stored name)", async () => {
    const tables: string[] = [];
    const base = fake("granted", tables);
    const client = {
      from: (table: string) => {
        if (table === "walked_places") throw new Error("must not be read");
        const c = base.from(table);
        if (table === "walk_runs") c.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: { code: "42P01" } });
        return c;
      },
    };
    const text = await loadHistoryDigest(client as never, "u1");
    expect(text).toContain("Old Port");
    // Saved walks hold the stop names: a completed walk with no run counts as fully reached.
    expect(text).toContain("2 of 2 stops reached");
    expect(tables).not.toContain("walked_places");
  });
});
