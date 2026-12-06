import { HttpStatusError } from "./http";

/** Jev (TypeSafe AI) is a decision model: one `choice` question in, probabilities out. Ported from the menu demo's call(). */
export const JEV_DEFAULT_URL = "https://api.typesafe.ai/v1/systemone";
export const JEV_DEFAULT_MODEL = "jev-latest";
/** USD per 1M input tokens (output is free); from the TypeSafe models page, unverified today. */
export const JEV_USD_PER_M_INPUT = 0.042;

export interface JevQuestion {
  type: "choice";
  instructions: string;
  criteria: Record<string, { definition: string }>;
}
export interface JevRequest {
  model?: string;
  state: string;
  questions: Record<string, JevQuestion>;
}
export interface JevAnswer {
  probabilities: Record<string, number>;
  /** Jev's own pick and confidence, when the response carries them. */
  choice?: string;
  confidence?: number;
}
export interface JevResponse {
  answers: Record<string, JevAnswer | undefined>;
}

/** Thrown for credit, billing or quota failures: the caller must stop paid calls, not retry. */
export class JevBillingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JevBillingError";
  }
}
export class JevDisabledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JevDisabledError";
  }
}
export class JevCapError extends Error {
  constructor(spentMicros: number, capMicros: number) {
    super(`Jev spend cap reached (${spentMicros} of ${capMicros} micro-USD)`);
    this.name = "JevCapError";
  }
}

/** Pessimistic cost estimate of one call in micro-dollars: ~3 chars per token (Hebrew-heavy JSON), input only. */
export function estimateJevMicros(body: unknown): number {
  const tokens = Math.ceil(JSON.stringify(body).length / 3);
  return Math.ceil(tokens * JEV_USD_PER_M_INPUT);
}

export interface JevClientOptions {
  /** Hard cap on what this client may spend in total, micro-USD. Required: no uncapped client exists. */
  capMicros: number;
  timeoutMs?: number;
  /** Test seam; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}

export interface JevClient {
  call(body: JevRequest, signal?: AbortSignal): Promise<{ data: JevResponse; costMicros: number }>;
  spentMicros(): number;
}

/** The key comes from the environment only (JEV_KEY); it is never logged or put in an error. */
export function createJevClient(opts: JevClientOptions): JevClient {
  const env = opts.env ?? process.env;
  let spent = 0;
  return {
    spentMicros: () => spent,
    async call(body, signal) {
      if (env.JEV_DISABLED === "1") throw new JevDisabledError("JEV_DISABLED is set");
      const key = env.JEV_KEY;
      if (!key) throw new JevDisabledError("JEV_KEY is not set");
      const payload: JevRequest = { ...body, model: body.model ?? env.JEV_MODEL ?? JEV_DEFAULT_MODEL };
      const cost = estimateJevMicros(payload);
      if (spent + cost > opts.capMicros) throw new JevCapError(spent, opts.capMicros);
      spent += cost; // counted before the call: a failed call may still have been billed
      const timeout = AbortSignal.timeout(opts.timeoutMs ?? 10_000);
      const res = await (opts.fetchImpl ?? fetch)(env.JEV_URL || JEV_DEFAULT_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify(payload),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => "")).slice(0, 200);
        if (res.status === 402 || res.status === 429 || /credit|billing|balance|quota|payment/i.test(detail)) throw new JevBillingError(`Jev ${res.status}`);
        throw new HttpStatusError(res.status, `Jev ${res.status}`);
      }
      const data = (await res.json()) as JevResponse;
      if (!data || typeof data.answers !== "object") throw new Error("Jev: no answers in the response");
      return { data, costMicros: cost };
    },
  };
}
