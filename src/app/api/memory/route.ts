import { NextResponse } from "next/server";

import { callerKey, learningRateLimiter, rateLimitedResponse } from "@/lib/api/rate-limit";
import { cleanUntrustedText } from "@/lib/llm/sanitize";
import { hasLearningConsent } from "@/lib/preferences/consent";
import { saveConfirmedFact } from "@/lib/preferences/fact-store";
import { isUnsafeMemoryText } from "@/lib/preferences/memory-proposal";
import { addWalkedPlace, cleanWalkedInput, deleteWalkedPlace, listWalkedPlaces, type WalkedOrigin } from "@/lib/preferences/walked-places";
import { createClient } from "@/lib/supabase/server";

const ORIGINS: WalkedOrigin[] = ["chat", "walk_end", "settings"];

/**
 * The walker's tap on "remember this?" (R6-4). Nothing reaches memory any other way: the server checks the text again,
 * requires learning consent, and writes with the walker's own session (RLS, own rows only).
 */
export async function POST(request: Request): Promise<NextResponse> {
  const verdict = learningRateLimiter.check(callerKey(request));
  if (!verdict.allowed) return rateLimitedResponse(verdict);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first.", code: "signin" }, { status: 401 });

  if (body.kind === "fact") {
    const text = typeof body.text === "string" ? cleanUntrustedText(body.text, 120) : "";
    if (text.length < 3 || isUnsafeMemoryText(text)) return NextResponse.json({ error: "Not something to remember." }, { status: 400 });
    if (!(await hasLearningConsent(supabase, user.id))) return NextResponse.json({ code: "consent" }, { status: 403 });
    const id = await saveConfirmedFact(supabase, user.id, text);
    return id ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Could not save." }, { status: 500 });
  }

  if (body.kind === "walked") {
    const place = cleanWalkedInput(body);
    if (!place.ok) return NextResponse.json({ error: place.error }, { status: 400 });
    if (!(await hasLearningConsent(supabase, user.id))) return NextResponse.json({ code: "consent" }, { status: 403 });
    const origin = ORIGINS.includes(body.origin as WalkedOrigin) ? (body.origin as WalkedOrigin) : "chat";
    const result = await addWalkedPlace(supabase, user.id, place.value, origin);
    if (result === "missing") return NextResponse.json({ code: "unavailable" }, { status: 503 });
    return result === "ok" ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Could not save." }, { status: 500 });
  }

  return NextResponse.json({ error: "kind must be fact or walked." }, { status: 400 });
}

/** The places the walker already walked, for "Things I remember about you". */
export async function GET(): Promise<NextResponse> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ walked: [] });
  const walked = await listWalkedPlaces(supabase, user.id, new Date(), { days: 3650, limit: 200 });
  return NextResponse.json({ walked: walked.map(({ id, source, label, walkedOn, createdAt }) => ({ id, source, label, walkedOn, createdAt })) });
}

/** `?kind=walked&id=…` forgets one place; `?all=1` forgets every place and every fact. */
export async function DELETE(request: Request): Promise<NextResponse> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const url = new URL(request.url);
  if (url.searchParams.get("all") === "1") {
    const [walked, facts] = await Promise.all([
      supabase.from("walked_places").delete().eq("user_id", user.id),
      supabase.from("standing_facts").delete().eq("user_id", user.id),
    ]);
    const missing = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";
    return (walked.error && !missing(walked.error)) || facts.error ? NextResponse.json({ error: "Could not forget everything." }, { status: 500 }) : new NextResponse(null, { status: 204 });
  }
  const id = url.searchParams.get("id") ?? "";
  if (url.searchParams.get("kind") !== "walked" || !/^[0-9a-zA-Z-]{1,64}$/.test(id)) return NextResponse.json({ error: "kind=walked and id required." }, { status: 400 });
  return (await deleteWalkedPlace(supabase, user.id, id)) ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: "Could not forget." }, { status: 500 });
}
