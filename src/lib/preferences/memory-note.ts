import type { SupabaseClient } from "@supabase/supabase-js";

import type { Coordinates } from "@/lib/types";

import { hasLearningConsent } from "./consent";
import { selectFactsForPrompt } from "./fact-extractor";
import { getStandingFacts } from "./fact-store";
import { listWalkedPlaces, osmSpot, type WalkedPlace } from "./walked-places";

export interface MemoryNote {
  /** Text for the model; the caller fences it as untrusted data (source "memory"). Empty when nothing is remembered. */
  note: string;
  /** Google places already walked: find_nearby / find_places never offer them (a search by name still finds them). */
  avoidPlaceIds: string[];
  avoidSpots: Coordinates[];
  walked: WalkedPlace[];
  /** Every remembered fact's stored text: what an offer may say it replaces. */
  facts: string[];
}

/**
 * What both chats know about the walker from earlier chats: their standing facts, then the places they already walked
 * (last 90 days, at most 30, labels only). Memory is a default: it never sets the walk's params or plan state.
 */
export async function buildMemoryNote(client: SupabaseClient, userId: string, now: Date): Promise<MemoryNote> {
  const [facts, walked] = await Promise.all([
    getStandingFacts(client as never, userId).catch(() => []),
    // Learning declined: places stored before are neither read into a chat nor used to hide places (they can still be deleted in Settings).
    hasLearningConsent(client, userId).then((ok) => (ok ? listWalkedPlaces(client, userId, now, { days: 90, limit: 100 }) : [])),
  ]);
  const chosen = selectFactsForPrompt(facts, now);
  // At most 30 names go to the model; every Google id still steers the searches.
  const labels = walked.flatMap((p) => (p.label ? [p.label] : [])).slice(0, 30);
  const note = [
    chosen.length ? `\nWhat you already remember about this walker (a default: this chat wins; do not ask again): ${chosen.map((f) => f.text).join("; ")}.` : "",
    labels.length ? `\nAlready walked (do not suggest unless asked): ${labels.join("; ")}.` : "",
  ].join("");
  return {
    note,
    avoidPlaceIds: walked.filter((p) => p.source === "google").map((p) => p.placeRef),
    avoidSpots: walked.flatMap((p) => (p.source === "osm" ? (osmSpot(p.placeRef) ?? []) : [])),
    walked,
    facts: facts.map((f) => f.text),
  };
}
