import { JevBillingError } from "@/lib/llm/providers/jev";

const BILLING_TEXT = /credit|billing|balance|quota|payment|insufficient|RESOURCE_EXHAUSTED/i;
const MAX_DEPTH = 3;

/** True when an error (or a cause up to 3 deep) means credit, billing or quota ran out: a paid run must stop, not retry. */
export function isBillingError(err: unknown, depth = 0): boolean {
  if (err === null || err === undefined || depth > MAX_DEPTH) return false;
  if (err instanceof JevBillingError) return true;
  const e = err as { status?: unknown; message?: unknown; cause?: unknown };
  if (e.status === 402) return true;
  if (typeof e.message === "string" && BILLING_TEXT.test(e.message)) return true;
  return isBillingError(e.cause, depth + 1);
}
