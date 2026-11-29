import { NextResponse } from "next/server";

import { callerKey, learningRateLimiter, rateLimitedResponse } from "@/lib/api/rate-limit";
import { cleanUntrustedText } from "@/lib/llm/sanitize";
import { hasLearningConsent } from "@/lib/preferences/consent";
import { saveConfirmedFact } from "@/lib/preferences/fact-store";
import { isUnsafeMemoryText } from "@/lib/preferences/memory-proposal";
import { addWalkedPlaces, cleanWalkedInput, deleteWalkedPlace, listWalkedPlaces, type WalkedInput, type WalkedOrigin } from "@/lib/preferences/walked-places";
import { createClient } from "@/lib/supabase/server";

/** More places than one walk can hold. */
const MAX_BATCH = 50;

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
    const replaces = typeof body.replaces === "string" ? cleanUntrustedText(body.replaces, 120) : "";
    const id = replaces ? await saveConfirmedFact(supabase, user.id, text, new Date(), replaces) : await saveConfirmedFact(supabase, user.id, text);
    return id ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Could not save." }, { status: 500 });
  }

  // A walk's end remembers all its places in one request ("walked_batch"), so the rate limit cannot cut it in half.
  if (body.kind === "walked" || body.kind === "walked_batch") {
    const raw: unknown[] = body.kind === "walked" ? [body] : Array.isArray(body.places) ? body.places : [];
    if (raw.length === 0 || raw.length > MAX_BATCH) return NextResponse.json({ error: "places must be 1-50." }, { status: 400 });
    // A place that does not pass is left out and counted: one odd stop must not lose the whole walk.
    const checked = raw.map((item) => cleanWalkedInput(typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {}));
    const places: WalkedInput[] = checked.flatMap((c) => (c.ok ? [c.value] : []));
    const skipped = checked.length - places.length;
    if (places.length === 0) return NextResponse.json({ error: checked.find((c) => !c.ok)?.error ?? "No place to save." }, { status: 400 });
    if (!(await hasLearningConsent(supabase, user.id))) return NextResponse.json({ code: "consent" }, { status: 403 });
    const origin = ORIGINS.includes(body.origin as WalkedOrigin) ? (body.origin as WalkedOrigin) : "chat";
    const result = await addWalkedPlaces(supabase, user.id, places, origin);
    if (result === "missing") return NextResponse.json({ code: "unavailable" }, { status: 503 });
    return result === "ok" ? NextResponse.json({ ok: true, ...(skipped ? { skipped } : {}) }) : NextResponse.json({ error: "Could not save." }, { status: 500 });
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
  return NextResponse.json({ walked: walked.map(({ id, source, placeRef, label, walkedOn, createdAt }) => ({ id, source, label, walkedOn, createdAt, ...(source === "google" ? { placeRef } : {}) })) });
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
