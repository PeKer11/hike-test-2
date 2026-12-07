import { cleanUntrustedText } from "@/lib/llm/sanitize";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import type { WalkRun } from "@/lib/walks/walk-runs";

/** The most the digest may cost per model call, by the conservative estimate below. */
export const HISTORY_DIGEST_MAX_TOKENS = 600;
/** The digest is fenced as data; this caps the block in characters whatever the estimate says. */
export const HISTORY_DIGEST_MAX_CHARS = 2_400;

const WALKS_SHOWN = 5;
const NAME_CHARS = 40;

/** A deliberately high guess (Hebrew and other non-ASCII text costs more per character): never under what a tokenizer would count. */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 3 + other * 0.75);
}

export interface DigestInput {
  /** The walker's own saved walks, any order. */
  walks: SavedWalk[];
  /** Their runs (may be empty when walk_runs is not available). */
  runs: WalkRun[];
  /** Names of places the walker rated up / down, newest first. */
  liked: string[];
  disliked: string[];
}

interface Walked {
  place: string;
  when: string;
  km: number | null;
  min: number | null;
  planned: number;
  /** Stops surely reached: a run stores only the FIRST stop not reached, so later ones may have been visited too. */
  reached: number;
  /** Names from the first stop not reached on. */
  unreached: string[];
}

/** Names from a map provider or the walker are data: cleaned, capped and free of the list separator. */
const name = (s: string): string => cleanUntrustedText(s, NAME_CHARS).replace(/;/g, ",");

function walkedOf(walk: SavedWalk, runs: WalkRun[]): Walked | null {
  const own = runs.filter((r) => r.walkId === walk.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const run = own[0];
  // A draft (built, never walked) says nothing about what happened.
  if (!run && walk.status !== "completed") return null;
  const planned = walk.stops.length;
  const reached = run && run.lastStopIndex !== null ? Math.min(run.lastStopIndex, planned) : planned;
  const distance = run?.distanceM ?? walk.distanceM;
  const min = run?.minutes ?? walk.totalMin;
  return {
    place: name(walk.areaLabel || walk.title || ""),
    when: (run?.startedAt ?? walk.completedAt ?? walk.createdAt).slice(0, 10),
    km: distance ? Math.round(distance / 100) / 10 : null,
    min: min ?? null,
    planned,
    reached,
    unreached: walk.stops.slice(reached).map((s) => name(s.name)).filter(Boolean),
  };
}

const reachedOf = (w: Walked): string => `${w.reached < w.planned ? "at least " : ""}${w.reached} of ${w.planned}`;

function render(walked: Walked[], liked: string[], disliked: string[], names: number): string {
  const lines: string[] = [];
  if (walked.length) {
    lines.push("Recent walks (newest first):");
    for (const w of walked) {
      const bits = [w.place || "walk", w.when, w.km !== null ? `${w.km} km` : "", w.min !== null ? `${w.min} min` : "", `${reachedOf(w)} stops reached`];
      lines.push(`- ${bits.filter(Boolean).join(", ")}`);
    }
  }
  const list = (label: string, items: string[]) => {
    const unique = [...new Set(items.filter(Boolean))].slice(0, names);
    if (unique.length) lines.push(`${label}: ${unique.join("; ")}`);
  };
  list("Liked", liked);
  list("Disliked", disliked);
  list("Skipped (planned, probably not reached; not a dislike)", walked.flatMap((w) => w.unreached));
  const early = walked.filter((w) => w.reached < w.planned).slice(0, 3);
  if (early.length) lines.push(`Ended with stops left: ${early.map((w) => `${w.place || "walk"} (${reachedOf(w)})`).join("; ")}`);
  return lines.join("\n");
}

/**
 * A short, plain summary of the walker's past walks, built by code (no model call). Empty when there is nothing to say.
 * Never above HISTORY_DIGEST_MAX_TOKENS: it gives up the oldest walks and the longest lists first.
 */
export function buildHistoryDigest(input: DigestInput): string {
  const walked = input.walks
    .flatMap((w) => {
      const x = walkedOf(w, input.runs);
      return x ? [x] : [];
    })
    .sort((a, b) => b.when.localeCompare(a.when))
    .slice(0, WALKS_SHOWN);
  const liked = input.liked.map(name);
  const disliked = input.disliked.map(name);
  for (let shown = walked.length; shown >= 0; shown--) {
    for (const names of [8, 5, 3, 1]) {
      const text = render(walked.slice(0, shown), liked, disliked, names);
      if (estimateTokens(text) <= HISTORY_DIGEST_MAX_TOKENS) return text;
    }
  }
  return "";
}
