import type { Posterior } from "./ranker";
import { RANKER_VERSION } from "./ranker";
import { consented, serviceClient } from "./walker";

// route_taste_weights (migration 20261208100000): one row per walker, about 2 x 38 numbers. Server (service role)
// writes only, and only with learning_consent = 'granted'. Removed by "Forget everything", on revoking consent and with the account.
const TABLE = "route_taste_weights";
type Db = NonNullable<ReturnType<typeof serviceClient>>;

/** The walker's personal offset, or null (no consent, no row, another model version, or any failure). */
export async function loadPosterior(userId: string, db: Db | null = serviceClient()): Promise<Posterior | null> {
  try {
    if (!db || !(await consented(db, userId))) return null;
    const { data } = await db.from(TABLE).select("model_version, mean, var, n").eq("user_id", userId).maybeSingle();
    if (!data || data.model_version !== RANKER_VERSION || !Array.isArray(data.mean) || !Array.isArray(data.var)) return null;
    return { mean: data.mean.map(Number), var: data.var.map(Number), n: Number(data.n) || 0 };
  } catch {
    return null;
  }
}

/** Never throws. */
export async function savePosterior(userId: string, p: Posterior, db: Db | null = serviceClient()): Promise<void> {
  try {
    if (!db || !(await consented(db, userId))) return;
    const { error } = await db.from(TABLE).upsert({ user_id: userId, model_version: RANKER_VERSION, mean: p.mean, var: p.var, n: p.n, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.code);
  } catch (err) {
    console.info("[route-taste] not stored:", err instanceof Error ? err.message : "error");
  }
}

/** "Forget everything" and revoked consent. False when the row may be left; a table that does not exist yet is fine. */
export async function forgetTaste(userId: string, db: Db | null = serviceClient()): Promise<boolean> {
  if (!db) return true;
  const { error } = await db.from(TABLE).delete().eq("user_id", userId);
  return !error || error.code === "42P01" || error.code === "PGRST205";
}
