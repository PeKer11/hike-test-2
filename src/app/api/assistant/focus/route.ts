import { NextResponse } from "next/server";

import { cleanFocusTypes } from "@/lib/assistant/focus";
import { readFocusMemory, saveFocusMemory } from "@/lib/preferences/attraction-focus";
import { createClient } from "@/lib/supabase/server";

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** The walker's remembered attraction types and the "only my types" switch. */
export async function GET(): Promise<NextResponse> {
  const { supabase, user } = await signedIn();
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  return NextResponse.json(await readFocusMemory(supabase, user.id));
}

export async function PUT(request: Request): Promise<NextResponse> {
  const { supabase, user } = await signedIn();
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { types?: unknown; strict?: unknown } | null;
  const change = {
    ...(Array.isArray(body?.types) ? { types: cleanFocusTypes(body.types) } : {}),
    ...(typeof body?.strict === "boolean" ? { strict: body.strict } : {}),
  };
  if (!Object.keys(change).length) return NextResponse.json({ error: "types or strict is required." }, { status: 400 });
  if (!(await saveFocusMemory(supabase, user.id, change))) return NextResponse.json({ error: "not saved" }, { status: 503 });
  return NextResponse.json(await readFocusMemory(supabase, user.id));
}
