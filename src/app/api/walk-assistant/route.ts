import { NextResponse } from "next/server";

import { createPlacesGate, placesDailyCap } from "@/lib/api/places-quota";
import { callerKey, chatRateLimiter, rateLimitedResponse, walkAssistantUserRateLimiter } from "@/lib/api/rate-limit";
import { runWalkTurn, type WalkPlanContext } from "@/lib/assistant/walk-turn";
import { selectFactsForPrompt } from "@/lib/preferences/fact-extractor";
import { getStandingFacts, learnFactsFromText } from "@/lib/preferences/fact-store";
import { runMeteredTurn } from "@/lib/llm/llm-client";
import { ceilingMicros } from "@/lib/llm/pricing";
import { TurnBusyError } from "@/lib/llm/turn-lock";
import { LlmBudgetExceededError } from "@/lib/llm/types";
import { hasLearningConsent } from "@/lib/preferences/consent";
import { createClient } from "@/lib/supabase/server";
import type { AttractionCategory } from "@/lib/types";

const KINDS = new Set<AttractionCategory>(["food", "nature", "park", "museum", "landmark", "viewpoint", "religious", "shopping", "entertainment", "other"]);

/** The device's plan state, clamped: names and short lines only, a sane budget, known kinds. It can only narrow what the model may propose. */
function parsePlan(raw: unknown): WalkPlanContext | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const p = raw as Record<string, unknown>;
  const strings = (v: unknown, max: number, len: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, len)).slice(0, max) : [];
  const budget = typeof p.budgetLeftMin === "number" && Number.isFinite(p.budgetLeftMin) ? Math.min(600, Math.max(0, Math.round(p.budgetLeftMin))) : undefined;
  return {
    baseline: strings(p.baseline, 12, 80),
    loop: p.loop === true,
    ...(budget !== undefined ? { budgetLeftMin: budget } : {}),
    excludedCategories: strings(p.excludedCategories, 10, 20).filter((c): c is AttractionCategory => KINDS.has(c as AttractionCategory)),
    excludedPlaces: strings(p.excludedPlaces, 8, 80),
    log: strings(p.log, 5, 80),
  };
}

/**
 * Free-form in-walk chat answered by the model with tools (find_places, one
 * proposal card). For now only the accounts in LLM_OWNER_USER_IDS; everyone else
 * gets `code: "notowner"` and the client uses the keyword chat instead.
 * TODO: a paid tier that opens this to more walkers.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const verdict = chatRateLimiter.check(callerKey(request));
  if (!verdict.allowed) return rateLimitedResponse(verdict);

  if (Number(request.headers.get("content-length") ?? 0) > 100_000) {
    return NextResponse.json({ error: "Request too large." }, { status: 413 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const pos = body.position as { lat?: unknown; lng?: unknown } | undefined;
  if (typeof pos?.lat !== "number" || typeof pos?.lng !== "number" || !Array.isArray(body.history) || body.history.length === 0) {
    return NextResponse.json({ error: "position and history required." }, { status: 400 });
  }
  if (pos.lat < -90 || pos.lat > 90 || pos.lng < -180 || pos.lng > 180) {
    return NextResponse.json({ error: "position out of range." }, { status: 400 });
  }
  const recent = (body.history as Array<{ role?: unknown; content?: unknown }>)
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-8);
  // The walker's turn comes last; an assistant line from the client has no authority: runWalkTurn puts every earlier
  // line in one fenced data block and only the newest walker words go to the model as a message.
  const lastRaw = recent[recent.length - 1];
  if (!lastRaw || lastRaw.role !== "user") return NextResponse.json({ error: "the last message must be the walker's." }, { status: 400 });
  const typed = (lastRaw.content as string).slice(0, 400);
  const history = recent.map((m) => ({ role: m.role as "user" | "assistant", content: (m.content as string).slice(0, 400) }));
  const pend = body.pending as { adds?: unknown; drops?: unknown; headBack?: unknown } | undefined;
  const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 80)).slice(0, 6) : []);
  const pending = pend && typeof pend === "object" ? { adds: names(pend.adds), drops: names(pend.drops), headBack: pend.headBack === true } : undefined;
  const stops = Array.isArray(body.stops)
    ? body.stops.filter((s): s is string => typeof s === "string").map((s) => s.slice(0, 80)).slice(0, 12)
    : [];

  const plan = parsePlan(body.plan);
  // Where each stop is (for replacing one with a place nearby); anything malformed is just unknown.
  const stopPoints = Array.isArray(body.stopPoints)
    ? body.stopPoints.slice(0, stops.length).map((p) => {
        const c = p as { lat?: unknown; lng?: unknown } | null;
        return c && typeof c.lat === "number" && typeof c.lng === "number" && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180 ? { lat: c.lat, lng: c.lng } : null;
      })
    : undefined;

  const radiusM =
    typeof body.radiusM === "number" && Number.isFinite(body.radiusM) ? Math.min(3000, Math.max(100, Math.round(body.radiusM))) : undefined;

  const maxAdds = typeof body.maxAdds === "number" && Number.isFinite(body.maxAdds) ? Math.min(3, Math.max(1, Math.round(body.maxAdds))) : undefined;

  const t = body.timing as Record<string, unknown> | undefined;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-2880, Math.min(2880, Math.round(v))) : null);
  const kmh = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0.5 && v <= 15 ? Math.round(v * 10) / 10 : null);
  const timing = t
    ? {
        elapsedMin: num(t.elapsedMin),
        remainingMin: num(t.remainingMin),
        availableMin: num(t.availableMin),
        overBudget: t.overBudget === true,
        plannedKmh: kmh(t.plannedKmh),
        measuredKmh: kmh(t.measuredKmh),
        spareMin: num(t.spareMin),
      }
    : undefined;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in.", code: "signin" }, { status: 401 });
  const userVerdict = walkAssistantUserRateLimiter.check(`user:${user.id}`);
  if (!userVerdict.allowed) return rateLimitedResponse(userVerdict);
  const owners = (process.env.LLM_OWNER_USER_IDS ?? "").split(",").map((s) => s.trim());
  if (!owners.includes(user.id)) return NextResponse.json({ code: "notowner" }, { status: 403 });

  const facts = selectFactsForPrompt(await getStandingFacts(supabase, user.id).catch(() => []), new Date());
  const memoryNote = facts.length
    ? `\nWhat you already know about this walker (use it, do not ask again): ${facts.map((f) => f.text).join("; ")}.`
    : "";

  const walkCeiling = ceilingMicros("WALK_TURN_CEILING_USD", 0.08);
  const places = createPlacesGate({ key: `places:user:${user.id}`, dailyCap: placesDailyCap("free", true), perTurnCap: 4 });

  try {
    const result = await runMeteredTurn(
      { userId: user.id, ip: callerKey(request) },
      3,
      async (choice, effort) => {
        const turn = await runWalkTurn({ history, position: { lat: pos.lat as number, lng: pos.lng as number }, stops, stopPoints, timing, memoryNote, choice, effort, costCeilingMicros: walkCeiling, places, pending, radiusM, maxAdds, explore: body.explore === true, plan });
        return { value: turn, billedMicros: turn.billedMicros };
      },
      {},
      { reserveMicros: walkCeiling, lockKey: `walk-assistant:${user.id}`, lockTtlMs: 60_000 },
    );
    // Sol only signals that something is worth keeping; what is stored is learned from the walker's own typed message, never from the model's wording.
    if ((result.remembered ?? []).length > 0 && (await hasLearningConsent(supabase, user.id))) {
      await learnFactsFromText(supabase, user.id, typed, { userId: user.id, ip: callerKey(request) }).catch(() => null);
    }
    return NextResponse.json({ reply: result.reply, ...(result.proposal ? { proposal: result.proposal } : {}), ...(result.noMatch ? { noMatch: result.noMatch } : {}) });
  } catch (error) {
    if (error instanceof TurnBusyError) {
      return NextResponse.json({ code: "busy", error: "Still working on your last message." }, { status: 409 });
    }
    if (error instanceof LlmBudgetExceededError) {
      console.warn("[walk-assistant] budget refused:", error.reason);
      return NextResponse.json({ code: "budget", error: "resting" }, { status: 429 });
    }
    console.warn("[walk-assistant] model failed:", error instanceof Error ? error.name : "unknown");
    return NextResponse.json({ code: "llm_unavailable", error: "failed" }, { status: 502 });
  }
}
