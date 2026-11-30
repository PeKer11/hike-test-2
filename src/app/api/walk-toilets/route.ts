import { NextResponse } from "next/server";

import { callerKey, chatRateLimiter, rateLimitedResponse } from "@/lib/api/rate-limit";
import { searchPublicToilets } from "@/lib/api/google-places-client";
import { createPlacesGate, createProjectPlacesGate, placesDailyCap } from "@/lib/api/places-quota";
import { redactForLog } from "@/lib/utils/redact";
import { createClient } from "@/lib/supabase/server";
import { haversineDistance } from "@/lib/utils/geo";

/** How far a public toilet may be and still be offered. */
const RADIUS_M = 800;

/**
 * The walk chat's "toilets" tap, asked only when the map data on the phone shows none nearby. One Google search,
 * signed in, under the same daily caps as every other place search.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const verdict = chatRateLimiter.check(callerKey(request));
  if (!verdict.allowed) return rateLimitedResponse(verdict);
  const body = (await request.json().catch(() => null)) as { position?: { lat?: unknown; lng?: unknown } } | null;
  const lat = body?.position?.lat;
  const lng = body?.position?.lng;
  if (typeof lat !== "number" || typeof lng !== "number" || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) {
    return NextResponse.json({ error: "position is required." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ code: "signin", error: "Sign in to search." }, { status: 401 });

  const owners = (process.env.LLM_OWNER_USER_IDS ?? "").split(",").map((o) => o.trim());
  const gate = createPlacesGate({ key: `places:user:${user.id}`, dailyCap: placesDailyCap("free", owners.includes(user.id)), perTurnCap: 1 });
  if (!(await gate.take()) || !(await createProjectPlacesGate(1).take())) return NextResponse.json({ code: "limit" }, { status: 429 });
  try {
    const here = { lat, lng };
    const [nearest] = (await searchPublicToilets(here, RADIUS_M)).sort(
      (a, b) => haversineDistance(here, a.coordinates) - haversineDistance(here, b.coordinates),
    );
    return NextResponse.json({ toilet: nearest ? { id: nearest.placeId, name: nearest.name, coordinates: nearest.coordinates } : null });
  } catch (error) {
    console.warn("[walk-toilets] search failed:", redactForLog(error));
    return NextResponse.json({ error: "search failed" }, { status: 502 });
  }
}
