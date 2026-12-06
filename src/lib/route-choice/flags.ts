type Env = Record<string, string | undefined>;

export interface RouteChoiceFlags {
  enabled: boolean;
  /** Pick and log, but always return A. */
  shadow: boolean;
  /** Walks to compare (A + B + C = 3). */
  n: number;
  /** Empty = nobody. */
  users: string[];
  dailyUsd: number;
  /** "none" = hand scorer only. The Haiku id is honoured only in shadow (best-of-n judgeFor). */
  judge: "jev" | "claude-haiku-5-5" | "none";
  judgeCeilingUsd: number;
  judgeTimeoutMs: number;
  deadlineMs: number;
  /** The personal scorer (§16): off, logged next to the hand scorer, or replacing it. */
  ranker: "off" | "shadow" | "on";
  /** The free D generators (§16.4): their router calls run only with this on. */
  generators: boolean;
}

const on = (v?: string) => ["1", "on", "true"].includes((v ?? "").toLowerCase());
const num = (v: string | undefined, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

function judgeModel(raw: string | undefined): RouteChoiceFlags["judge"] {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "jev" || v === "claude-haiku-5-5") return v;
  if (v && v !== "none") console.warn("[route-choice] unknown ROUTE_JUDGE_MODEL: using the hand scorer");
  return "none";
}

/** Everything is off unless ROUTE_BEST_OF_N is on. */
export function routeChoiceFlags(env: Env = process.env): RouteChoiceFlags {
  return {
    enabled: on(env.ROUTE_BEST_OF_N),
    shadow: on(env.ROUTE_BEST_OF_N_SHADOW),
    n: Math.min(3, Math.max(1, Math.round(num(env.ROUTE_BEST_OF_N_N, 3)))),
    users: (env.ROUTE_BEST_OF_N_USERS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    dailyUsd: num(env.ROUTE_BEST_OF_N_DAILY_USD, 1),
    judge: judgeModel(env.ROUTE_JUDGE_MODEL),
    judgeCeilingUsd: num(env.ROUTE_JUDGE_CEILING_USD, 0.03),
    judgeTimeoutMs: num(env.ROUTE_JUDGE_TIMEOUT_MS, 10_000),
    deadlineMs: num(env.ROUTE_BEST_OF_N_DEADLINE_MS, 25_000),
    generators: on(env.ROUTE_GENERATORS),
    ranker: env.ROUTE_RANKER === "shadow" || env.ROUTE_RANKER === "on" ? env.ROUTE_RANKER : "off",
  };
}

/** Whether this user's build may go through best-of-N at all. */
export const bestOfNAllowed = (f: RouteChoiceFlags, userId: string | undefined): boolean => f.enabled && f.n > 1 && Boolean(userId) && f.users.includes(userId!) && !bestOfNDisabledToday();

// In-process, per UTC day: a cap on what best-of-N spends beyond plain builds, and kill switches after a billing error.
const day = () => new Date().toISOString().slice(0, 10);
let spendDay = day();
let spentMicros = 0;
let judgeOffDay: string | null = null;
let bestOfNOffDay: string | null = null;

export const dailySpentMicros = () => (spendDay === day() ? spentMicros : 0);
export function addDailySpend(micros: number): void {
  if (spendDay !== day()) {
    spendDay = day();
    spentMicros = 0;
  }
  spentMicros += micros;
}
export const dailyCapReached = (f: RouteChoiceFlags) => dailySpentMicros() >= f.dailyUsd * 1_000_000;
export const judgeDisabledToday = () => judgeOffDay === day();
export function disableJudgeToday(): void {
  judgeOffDay = day();
}
export const bestOfNDisabledToday = () => bestOfNOffDay === day();
export function disableBestOfNToday(): void {
  bestOfNOffDay = day();
}
/** Test seam. */
export function resetRouteChoiceState(): void {
  spendDay = day();
  spentMicros = 0;
  judgeOffDay = null;
  bestOfNOffDay = null;
}
