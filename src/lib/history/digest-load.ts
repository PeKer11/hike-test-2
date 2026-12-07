import type { SupabaseClient } from "@supabase/supabase-js";

import { hasLearningConsent } from "@/lib/preferences/consent";
import { listMyWalks } from "@/lib/walks/saved-walks";
import { listRunsForWalks, type WalkRun } from "@/lib/walks/walk-runs";

import { buildHistoryDigest } from "./digest";

/** How many saved walks are looked at to find the last five that were walked. */
const WALKS_READ = 15;

/**
 * The walker's history digest for the chat (empty without learning consent, on any failure, or when there is nothing yet). Reads only what the app stores
 * today: saved walks, their runs (when the walk_runs table exists) and the walker's own thumbs on named places.
 */
export async function loadHistoryDigest(client: SupabaseClient, userId: string): Promise<string> {
  try {
    // Only with learning consent on the server (any failure counts as no consent); nothing else is read without it.
    if (!(await hasLearningConsent(client, userId))) return "";
    const walks = await listMyWalks(client, userId, WALKS_READ);
    const runs: WalkRun[] = await listRunsForWalks(client, walks.map((w) => w.id)).catch(() => []);
    const { data } = await client
      .from("attraction_feedback")
      .select("signal, poi_name")
      .eq("user_id", userId)
      .not("poi_name", "is", null)
      .order("updated_at", { ascending: false })
      .limit(40);
    const rows = (Array.isArray(data) ? data : []) as { signal: string; poi_name: string | null }[];
    const named = (signal: string) => rows.flatMap((r) => (r.signal === signal && r.poi_name ? [r.poi_name] : []));
    return buildHistoryDigest({ walks, runs, liked: named("upvote"), disliked: named("downvote") });
  } catch {
    return "";
  }
}
