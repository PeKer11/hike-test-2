/** What "Forget everything" deletes or resets. Kept out of the route file: Next allows only its own exports there. */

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
