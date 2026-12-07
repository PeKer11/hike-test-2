import { createHash } from "node:crypto";

import { createClient } from "@supabase/supabase-js";

import { detectDefects } from "@/lib/aligner/detectors";

import { rankerFeatures } from "./ranker-features";

import type { ChoiceLog, RouteCandidate } from "./index";

// The route_choice_events table (migration 20261207100000) is service-role only. Rows hold numbers, kinds, rule ids and
// hashed place ids: no names, coordinates, origin, walker text or judge prose.
const TABLE = "route_choice_events";
type Env = Record<string, string | undefined>;

function serviceClient(env: Env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

/** `placeId` of each stop, when the caller's payload has them (a build action does). */
const placeIds = (payload: unknown): Array<string | undefined> => ((payload as { stops?: Array<{ placeId?: string }> } | null)?.stops ?? []).map((s) => s.placeId);

export function choiceRow(input: { id?: string; userId: string; rulesVersion: string; shadow: boolean; costMicros: number; log: ChoiceLog; candidates: RouteCandidate<unknown>[] }) {
  const { log } = input;
  return {
    // The build's id, given to the walker's app so what they do later can find these walks (ROUTE_TASTE_LEARN).
    ...(input.id ? { id: input.id } : {}),
    user_id: input.userId,
    rules_version: input.rulesVersion,
    shadow: input.shadow,
    candidates: input.candidates.map((c) => {
      const ids = placeIds(c.payload);
      return {
        label: c.label,
        stops: c.features.stops.map((s, i) => ({
          kind: s.category,
          visitMin: s.visitMin,
          // No key for somewhere to sleep or an address: it could point at where the walker stays.
          ...(!s.lodging && ids[i] ? { poi_key: createHash("sha256").update(ids[i]).digest("hex") } : {}),
        })),
        totalMin: Math.round(c.features.totalMin),
        km: Math.round(c.features.km * 10) / 10,
        flags: detectDefects(c.features).map((d) => d.code),
        verdict: c.features.rules.map((r) => ({ rule: r.rule, status: r.status })),
        // The ranker's numbers for this walk (§16.2: storable), so a later signal can be learned from.
        x: rankerFeatures(c.features).map((v) => Math.round(v * 10_000) / 10_000),
      };
    }),
    generated: log.generated,
    dropped: log.dropped,
    perm: log.permutation?.join(",") ?? null,
    judge_model: log.judge ?? null,
    judge_winner: log.judgeWinner ?? null,
    judge_confidence: log.judgeConfidence ?? null,
    judge_violations: log.judgeViolations ?? null,
    hand_pick: log.handPick,
    // Only when the ranker ran: its columns come with migration 20261208100000.
    ...(log.rankerPick && log.rankerScores && log.propensity
      ? { ranker_pick: log.rankerPick, ranker_scores: log.rankerScores, propensity: log.propensity[log.survivors.indexOf(log.rankerPick)] ?? null }
      : {}),
    shown: input.shadow ? "A" : log.winner,
    cost_micros: Math.round(input.costMicros),
    ms: log.ms,
  };
}

/** Stores one row when ROUTE_CHOICE_LOG_DB is on and the walker agreed to learning. Never throws: the console is the fallback. */
export async function storeChoice(row: ReturnType<typeof choiceRow>, env: Env = process.env): Promise<void> {
  if (env.ROUTE_CHOICE_LOG_DB !== "1") return;
  try {
    const db = serviceClient(env);
    if (!db) throw new Error("no service role");
    const consent = await db.from("profiles").select("learning_consent").eq("id", row.user_id).maybeSingle();
    if (consent.error || consent.data?.learning_consent !== "granted") return;
    const { error } = await db.from(TABLE).insert(row);
    if (error) throw new Error(error.code);
  } catch (err) {
    console.info("[route-choice] not stored:", err instanceof Error ? err.message : "error", JSON.stringify({ ...row, user_id: undefined }));
  }
}

/** "Forget everything". Returns false when rows may be left; a table that does not exist yet is fine. */
export async function forgetChoices(userId: string, env: Env = process.env): Promise<boolean> {
  const db = serviceClient(env);
  if (!db) return true;
  const { error } = await db.from(TABLE).delete().eq("user_id", userId);
  return !error || error.code === "42P01" || error.code === "PGRST205";
}
