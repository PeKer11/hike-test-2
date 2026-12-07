import { NextResponse } from "next/server";

import { runOverpassQuery } from "@/lib/attractions/overpass-client";
import { getDirections } from "@/lib/api/ors-client";
import { callerKey, orsRateLimiter, rateLimitedResponse } from "@/lib/api/rate-limit";
import type { Coordinates } from "@/lib/types";
import { corridorQuery, parseBackWays } from "@/lib/walk/back-ways";
import { isStreetLevel } from "@/lib/walk/route-comfort";
import { runComfort } from "@/lib/walk/route-comfort-run";

const MAX_WAYPOINTS = 14;
const MAX_GEOMETRY_POINTS = 8000;

function isCoordinate(value: unknown): value is Coordinates {
  if (typeof value !== "object" || value === null) return false;
  const { lat, lng } = value as Record<string, unknown>;
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function isCoordinateList(value: unknown, min: number, max: number): value is Coordinates[] {
  return Array.isArray(value) && value.length >= min && value.length <= max && value.every(isCoordinate);
}

/**
 * How much of a freshly built walk runs on back-ways, and, when that is worth it and the level allows, one alternative
 * line around them. Stateless and best-effort: any failure is a 502 and the caller keeps the original route. At most
 * one router call per request; never any with the "shortest" level. Only a share is logged: no coordinates, no user.
 */
export async function POST(request: Request): Promise<NextResponse> {
  // The e2e server has no business asking real services anything.
  if (process.env.ROUTE_COMFORT_OFF === "1") return NextResponse.json({ error: "off" }, { status: 503 });

  const verdict = orsRateLimiter.check(callerKey(request));
  if (!verdict.allowed) return rateLimitedResponse(verdict);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { waypoints, geometry, level, night } = body;
  if (!isCoordinateList(waypoints, 2, MAX_WAYPOINTS) || !isCoordinateList(geometry, 2, MAX_GEOMETRY_POINTS) || !isStreetLevel(level) || typeof night !== "boolean") {
    return NextResponse.json({ error: "waypoints, geometry, level and night are required." }, { status: 400 });
  }

  try {
    const result = await runComfort(
      { waypoints, geometry, level, night, anchored: true },
      {
        fetchWays: async (route) => parseBackWays((await runOverpassQuery(corridorQuery(route))) as unknown as Parameters<typeof parseBackWays>[0]),
        directions: getDirections,
      },
    );
    console.info(`[route-comfort] back-way share ${(result.share * 100).toFixed(1)}%${result.candidate ? " (alternative found)" : ""}`);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Comfort check unavailable." }, { status: 502 });
  }
}
