import { consented, serviceClient } from "./walker";
import { eventPairs, newPosterior, updatePosteriorX, type TasteEvent } from "./personal";
import { GLOBAL_WEIGHTS } from "./ranker";
import { FEATURE_NAMES } from "./ranker-features";
import { loadPosterior, savePosterior } from "./taste-store";

/**
 * Learning from what the walker already does in the app (§16.2 table), behind ROUTE_TASTE_LEARN and learning consent.
 * The counterpart walk comes from the walks stored for that build in route_choice_events: nothing the walker sees changes.
 */
export const LEARN_KINDS = ["finished", "dropped", "comfort_revert"] as const;
export type LearnKind = (typeof LEARN_KINDS)[number];
export const isLearnKind = (v: unknown): v is LearnKind => LEARN_KINDS.includes(v as LearnKind);
export const learnFlag = (env: Record<string, string | undefined> = process.env) => ["1", "on", "true"].includes((env.ROUTE_TASTE_LEARN ?? "").toLowerCase());

const TABLE = "route_choice_events";
/** Marks the signals already learned from a row, so each counts once. */
const MARK = "walker:";

interface StoredRow {
  shown: string | null;
  dropped: Array<{ label: string }> | null;
  outcome: string | null;
  candidates: Array<{ label: string; x?: number[] }>;
}

const vec = (c: { x?: number[] } | undefined) => (Array.isArray(c?.x) && c.x.length === FEATURE_NAMES.length ? c.x.map(Number) : null);
const dot = (x: number[]) => x.reduce((s, v, i) => s + v * (GLOBAL_WEIGHTS[i] ?? 0), 0);

/** The event as numbers, or null when the build has no counterpart walk for it. */
export function rowEvent(row: StoredRow, kind: LearnKind): TasteEvent<number[]> | null {
  const shownLabel = row.shown ?? "A";
  const shown = vec(row.candidates.find((c) => c.label === shownLabel));
  if (!shown) return null;
  if (kind === "comfort_revert") {
    const comfort = vec(row.candidates.find((c) => c.label === "Dcomfort"));
    return comfort ? { kind, original: shown, comfort } : null;
  }
  const out = new Set((row.dropped ?? []).map((d) => d.label));
  const others = row.candidates.filter((c) => c.label !== shownLabel && !out.has(c.label)).map(vec).filter((v): v is number[] => v !== null);
  if (!others.length) return null;
  // The runner-up: the survivor the global weights rank best after the shown walk.
  const runnerUp = others.reduce((a, b) => (dot(b) > dot(a) ? b : a));
  return { kind, walk: shown, runnerUp };
}

type Db = NonNullable<ReturnType<typeof serviceClient>>;
export type LearnResult = "learned" | "no_consent" | "no_build" | "no_pair" | "already";

/** One signal on one build: update and save the walker's offset. Consent is checked first; nothing is written without it. */
export async function learnFromEvent(userId: string, ref: string, kind: LearnKind, db: Db | null = serviceClient()): Promise<LearnResult> {
  if (!db || !(await consented(db, userId))) return "no_consent";
  const { data } = await db.from(TABLE).select("shown, dropped, outcome, candidates").eq("id", ref).eq("user_id", userId).maybeSingle();
  const row = data as StoredRow | null;
  if (!row || !Array.isArray(row.candidates)) return "no_build";
  const done = row.outcome?.startsWith(MARK) ? row.outcome.slice(MARK.length).split(",") : [];
  if (done.includes(kind)) return "already";
  const event = rowEvent(row, kind);
  const pairs = event ? eventPairs(event) : [];
  if (!pairs.length) return "no_pair";
  const start = (await loadPosterior(userId, db)) ?? newPosterior(FEATURE_NAMES.length);
  await savePosterior(userId, pairs.reduce((p, pair) => updatePosteriorX(p, pair, GLOBAL_WEIGHTS), start), db);
  // An owner label in `outcome` is kept as it is.
  if (!row.outcome || done.length) await db.from(TABLE).update({ outcome: MARK + [...done, kind].join(",") }).eq("id", ref).eq("user_id", userId);
  return "learned";
}
