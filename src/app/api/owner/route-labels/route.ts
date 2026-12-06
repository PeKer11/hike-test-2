import { NextResponse } from "next/server";

import { isLabelOwner, OWNER_PREFIX, validPick } from "@/lib/route-choice/owner-labels";
import { serviceClient } from "@/lib/route-choice/walker";
import { createClient } from "@/lib/supabase/server";

const TABLE = "route_choice_events";
const MAX_ROWS = 200;
const notFound = () => new NextResponse(null, { status: 404 });

async function owner(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return isLabelOwner(user?.id) ? user!.id : null;
}

/** The owner's own compared builds, newest first. Owner-only (ROUTE_OWNER_LABELS + LLM_OWNER_USER_IDS); anyone else gets 404. */
export async function GET(): Promise<NextResponse> {
  const id = await owner();
  const db = serviceClient();
  if (!id || !db) return notFound();
  const { data, error } = await db.from(TABLE).select("id, created_at, shown, hand_pick, ranker_pick, outcome, candidates, dropped").eq("user_id", id).order("created_at", { ascending: false }).limit(MAX_ROWS);
  if (error) return NextResponse.json({ error: "Could not load." }, { status: 500 });
  return NextResponse.json({ rows: data ?? [] });
}

/** Saves the owner's pick on one of his own rows. */
export async function POST(request: Request): Promise<NextResponse> {
  const id = await owner();
  const db = serviceClient();
  if (!id || !db) return notFound();
  let body: { id?: unknown; pick?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id) || !validPick(body.pick)) return NextResponse.json({ error: "id and pick are required." }, { status: 400 });
  const { error } = await db.from(TABLE).update({ outcome: `${OWNER_PREFIX}${body.pick}` }).eq("id", body.id).eq("user_id", id);
  if (error) return NextResponse.json({ error: "Could not save." }, { status: 500 });
  return new NextResponse(null, { status: 204 });
}
