import { NextResponse } from "next/server";

import { MEMORY_TABLES, PROFILE_LEARNED_RESET } from "@/lib/preferences/forget-tables";
import { forgetChoices } from "@/lib/route-choice/store";
import { forgetTaste } from "@/lib/route-choice/taste-store";
import { createClient } from "@/lib/supabase/server";

/** Tables that may not exist yet (their migration is not applied): a missing table is not a failure. */
const OPTIONAL_TABLES: readonly string[] = ["social_profiles", "taste_summaries", "user_blocks", "walked_places"];
const isMissingTable = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";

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
