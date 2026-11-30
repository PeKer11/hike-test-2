import { cleanFocusTypes, type FocusType } from "@/lib/assistant/focus";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/** The walker's remembered attraction types. `available` is false until the migration is applied. */
export interface FocusMemory {
  types: FocusType[];
  strict: boolean;
  available: boolean;
}

const NOTHING: FocusMemory = { types: [], strict: false, available: false };

/** The walker may write their own row, so every read is cleaned. A missing column simply means nothing is remembered. */
export async function readFocusMemory(supabase: Client, userId: string): Promise<FocusMemory> {
  try {
    const { data, error } = await supabase.from("profiles").select("attraction_focus, attraction_focus_strict").eq("id", userId).maybeSingle();
    if (error) return NOTHING;
    const row = data as { attraction_focus?: unknown; attraction_focus_strict?: unknown } | null;
    return { types: cleanFocusTypes(row?.attraction_focus), strict: row?.attraction_focus_strict === true, available: true };
  } catch {
    return NOTHING;
  }
}

/** Saves only what is given. False when it could not be saved. */
export async function saveFocusMemory(supabase: Client, userId: string, change: { types?: FocusType[]; strict?: boolean }): Promise<boolean> {
  const row = {
    ...(change.types ? { attraction_focus: cleanFocusTypes(change.types) } : {}),
    ...(change.strict !== undefined ? { attraction_focus_strict: change.strict } : {}),
  };
  try {
    const { error } = await supabase.from("profiles").update(row).eq("id", userId);
    return !error;
  } catch {
    return false;
  }
}
