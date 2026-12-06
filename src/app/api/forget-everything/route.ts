import { NextResponse } from "next/server";

import { forgetChoices } from "@/lib/route-choice/store";
import { forgetTaste } from "@/lib/route-choice/taste-store";
import { createClient } from "@/lib/supabase/server";

/** Everything Traike has learned about a walker. Each table has an own-row delete policy. */
export const MEMORY_TABLES = [
  "session_summaries",
  "assistant_chats",
  "assistant_messages",
  "walk_summaries",
  "place_interactions",
  "standing_facts",
  "category_preferences",
  "prompt_exchanges",
  "routine_habits",
  // Social opt-in (S1/S2): deleting the row also stops the walker's votes counting.
  "community_optin",
  // Places the walker recommended (R1).
  "place_recommendations",
  // The walker's own thumbs up/down rows (the aggregate views only count rows that exist).
  "attraction_feedback",
  // Walk history (built, bookmarked, finished) and the walker's friend links.
  "saved_walks",
  // Each walk's runs (also cascade with the walk) and the walker's saved places list.
  "walk_runs",
  "saved_places",
  // Round 2 social (migrations A-E; the tables may not exist yet, which is fine). Deleting the profile cascades to
  // presence (walk_presence) and walk requests. abuse_reports is kept on purpose (safety); counsel item.
  "social_profiles",
  "taste_summaries",
  // Places the walker said they already walked (R6-4; the table may not exist yet).
  "walked_places",
] as const;

/** Tables the walker's own session cannot touch: deleted with the service role. */
export const SERVICE_ROLE_TABLES = ["route_choice_events", "route_taste_weights"] as const;

/** Tables that may not exist yet (their migration is not applied): a missing table is not a failure. */
const OPTIONAL_TABLES: readonly string[] = ["social_profiles", "taste_summaries", "user_blocks", "walked_places"];
const isMissingTable = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";

/**
 * Learned columns on `profiles`, reset to their column defaults. `callout_level`
 * and `ui_language` are settings the walker chose, not things learned, so they stay.
 */
export const PROFILE_LEARNED_RESET = {
  walking_pace_min_per_km: null,
  preferred_categories: [],
  typical_visit_minutes: null,
  group_preference: null,
  pace_by_env: {},
  typical_walk_minutes: null,
  companion_prefs: {},
  session_count: 0,
  // The remembered attraction types; the "only my types" switch is a setting and stays.
  attraction_focus: [],
} as const;

/** "Forget everything": deletes the signed-in walker's learned data. */
export async function DELETE(): Promise<NextResponse> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse(null, { status: 204 });

  const failed: string[] = [];
  for (const table of MEMORY_TABLES) {
    const { error } = await supabase.from(table).delete().eq("user_id", user.id);
    if (error && !(OPTIONAL_TABLES.includes(table) && isMissingTable(error))) failed.push(table);
  }
  if (!(await forgetChoices(user.id))) failed.push("route_choice_events");
  if (!(await forgetTaste(user.id))) failed.push("route_taste_weights");
  // Blocks the walker made (blocks against them are kept: they protect the other person).
  const { error: blocksError } = await supabase.from("user_blocks").delete().eq("blocker", user.id);
  if (blocksError && !isMissingTable(blocksError)) failed.push("user_blocks");
  // friendships has no user_id: the walker is either side of the link.
  const { error: friendsError } = await supabase
    .from("friendships")
    .delete()
    .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`);
  if (friendsError) failed.push("friendships");
  const reset = (columns: Record<string, unknown>) => supabase.from("profiles").update(columns).eq("id", user.id);
  let { error: profileError } = await reset(PROFILE_LEARNED_RESET);
  // A project without the attraction-types column yet still forgets everything else.
  if (profileError && ["42703", "PGRST204"].includes(profileError.code ?? "")) {
    const { attraction_focus: _focus, ...rest } = PROFILE_LEARNED_RESET;
    ({ error: profileError } = await reset(rest));
  }
  if (profileError) failed.push("profiles");
  if (failed.length > 0) {
    return NextResponse.json({ error: "Could not clear everything.", failed }, { status: 500 });
  }
  return new NextResponse(null, { status: 204 });
}
