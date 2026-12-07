import { NextResponse } from "next/server";

import { routeChoiceFlags } from "@/lib/route-choice/flags";
import { isLearnKind, learnFlag, learnFromEvent } from "@/lib/route-choice/learn";
import { topLearned } from "@/lib/route-choice/personal";
import { RANKER_VERSION } from "@/lib/route-choice/ranker";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What the walker did with a compared build (finished, dropped, reverted the main-streets line), behind
 * ROUTE_TASTE_LEARN. Learned only with learning consent and only from their own build's stored walks. Always 204:
 * the app sends and forgets.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (!learnFlag()) return new NextResponse(null, { status: 204 });
  let body: { ref?: unknown; kind?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (typeof body.ref !== "string" || !UUID.test(body.ref) || !isLearnKind(body.kind)) return NextResponse.json({ error: "ref and kind required." }, { status: 400 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await learnFromEvent(user.id, body.ref, body.kind);
  } catch {
    // Learning is best effort: the walker is never told.
  }
  return new NextResponse(null, { status: 204 });
}

/**
 * The settings section "What the app learned about your walks": the 3 strongest learned preferences, read with the
 * walker's own session (their own-row select policy). Hidden while ROUTE_RANKER is off, for guests, and before 5 events.
 */
export async function GET(): Promise<NextResponse> {
  const hidden = NextResponse.json({ show: false });
  if (routeChoiceFlags().ranker === "off") return hidden;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return hidden;
  try {
    const { data } = await supabase.from("route_taste_weights").select("model_version, mean, var, n").eq("user_id", user.id).maybeSingle();
    if (!data || data.model_version !== RANKER_VERSION || !Array.isArray(data.mean)) return hidden;
    const top = topLearned({ mean: data.mean.map(Number), var: Array.isArray(data.var) ? data.var.map(Number) : [], n: Number(data.n) || 0 });
    return top.length ? NextResponse.json({ show: true, top }) : hidden;
  } catch {
    return hidden;
  }
}

/** Reset: deletes the walker's learned row with their own session (their own-row delete policy). */
export async function DELETE(): Promise<NextResponse> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { error } = await supabase.from("route_taste_weights").delete().eq("user_id", user.id);
  if (error && error.code !== "42P01" && error.code !== "PGRST205") return NextResponse.json({ error: "Could not reset." }, { status: 500 });
  return new NextResponse(null, { status: 204 });
}
