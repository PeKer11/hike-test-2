import { NextResponse } from "next/server";

import { isLearnKind, learnFlag, learnFromEvent } from "@/lib/route-choice/learn";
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
