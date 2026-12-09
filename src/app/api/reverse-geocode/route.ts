import { NextRequest, NextResponse } from "next/server";

import { reverseCity } from "@/lib/api/nominatim-client";
import { callerKey, nominatimRateLimiter, rateLimitedResponse } from "@/lib/api/rate-limit";
import { roundCoord } from "@/lib/reverse-geocode";

/** The town name for a position (free OSM Nominatim). The position is rounded to ~1 km here, whatever the caller sent. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const verdict = nominatimRateLimiter.check(callerKey(request));
  if (!verdict.allowed) return rateLimitedResponse(verdict);

  const p = request.nextUrl.searchParams;
  const lat = Number(p.get("lat"));
  const lng = Number(p.get("lng"));
  const lang = p.get("lang") === "en" ? "en" : "he";
  if (!p.get("lat") || !p.get("lng") || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ city: null }, { status: 400 });
  }
  const city = await reverseCity(roundCoord(lat), roundCoord(lng), lang);
  return NextResponse.json({ city });
}
