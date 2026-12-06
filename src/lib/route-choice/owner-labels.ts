/**
 * The owner's labels on his own shadow builds (§16.6 step 2). Rows are route_choice_events (kinds, minutes, km, flags:
 * no names); the owner's pick is kept in `outcome` as "owner:<label>" or "owner:same".
 */
export const OWNER_PREFIX = "owner:";
export const HELD_OUT_SHARE = 0.3;
const PICK = /^(A|B|C|D\+|D-|Dmix|Dcomfort|same)$/;

export interface EventRow {
  id: string;
  created_at: string;
  shown: string | null;
  outcome: string | null;
  candidates: Array<{ label: string }>;
}

export const validPick = (v: unknown): v is string => typeof v === "string" && PICK.test(v);
export const ownerPick = (outcome: string | null): string | null => (outcome?.startsWith(OWNER_PREFIX) ? outcome.slice(OWNER_PREFIX.length) : null);

/** Only the owner's own flag plus his user id opens the page and its API. */
export function isLabelOwner(userId: string | undefined, env: Record<string, string | undefined> = process.env): boolean {
  if (env.ROUTE_OWNER_LABELS !== "1" || !userId) return false;
  return (env.LLM_OWNER_USER_IDS ?? "").split(",").map((s) => s.trim()).includes(userId);
}

/** The newest 30% of the labelled rows are held out and never trained on; the rest may be. */
export function splitHeldOut<T extends Pick<EventRow, "created_at">>(labelled: T[]): { train: T[]; heldOut: T[] } {
  const sorted = [...labelled].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const cut = sorted.length - Math.ceil(sorted.length * HELD_OUT_SHARE);
  return { train: sorted.slice(0, cut), heldOut: sorted.slice(cut) };
}
