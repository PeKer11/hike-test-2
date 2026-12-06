import { describe, expect, it, vi } from "vitest";

import { createJevClient, estimateJevMicros, JevBillingError, JevCapError, JevDisabledError } from "@/lib/llm/providers/jev";
import { jevJudge } from "@/lib/route-choice/judge-jev";

const body = { state: "s", questions: { pick: { type: "choice" as const, instructions: "i", criteria: { X: { definition: "x" } } } } };
const ok = (probabilities: Record<string, number>) => vi.fn(async () => new Response(JSON.stringify({ answers: { pick: { probabilities } } }), { status: 200 }));
const env = { JEV_KEY: "secret-key-123" };

describe("jev client", () => {
  it("posts the decision request with the bearer key, the default model, and counts the cost", async () => {
    const f = ok({ X: 1 });
    const c = createJevClient({ capMicros: 10_000, fetchImpl: f as never, env });
    const r = await c.call(body);
    expect(r.data.answers.pick?.probabilities.X).toBe(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.typesafe.ai/v1/systemone");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer secret-key-123");
    expect(JSON.parse(init.body as string).model).toBe("jev-latest");
    expect(c.spentMicros()).toBe(estimateJevMicros({ ...body, model: "jev-latest" }));
  });
  it("honours JEV_URL and JEV_MODEL", async () => {
    const f = ok({ X: 1 });
    await createJevClient({ capMicros: 10_000, fetchImpl: f as never, env: { ...env, JEV_URL: "http://x/y", JEV_MODEL: "m1" } }).call(body);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe("http://x/y");
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).model).toBe("m1");
  });
  it("makes no request without a key, or when JEV_DISABLED=1", async () => {
    const f = ok({});
    await expect(createJevClient({ capMicros: 1000, fetchImpl: f as never, env: {} }).call(body)).rejects.toBeInstanceOf(JevDisabledError);
    await expect(createJevClient({ capMicros: 1000, fetchImpl: f as never, env: { ...env, JEV_DISABLED: "1" } }).call(body)).rejects.toBeInstanceOf(JevDisabledError);
    expect(f).not.toHaveBeenCalled();
  });
  it("stops at its hard cap before calling", async () => {
    const f = ok({ X: 1 });
    const c = createJevClient({ capMicros: estimateJevMicros({ ...body, model: "jev-latest" }), fetchImpl: f as never, env });
    await c.call(body);
    await expect(c.call(body)).rejects.toBeInstanceOf(JevCapError);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("a billing failure is its own error, and the key never appears in it", async () => {
    const f = vi.fn(async () => new Response("insufficient credit", { status: 402 }));
    const err = await createJevClient({ capMicros: 10_000, fetchImpl: f as never, env }).call(body).catch((e) => e);
    expect(err).toBeInstanceOf(JevBillingError);
    expect(String(err.message)).not.toContain("secret-key-123");
  });
});

describe("jevJudge", () => {
  const input = { rules: "R", request: {}, candidates: [{ label: "X" }, { label: "Y" }] as never };
  const judge = (p: Record<string, number>) => jevJudge({ call: async () => ({ data: { answers: { pick: { probabilities: p } } }, costMicros: 3 }), spentMicros: () => 0 });
  it("returns the most likely label", async () => {
    expect(await judge({ X: 0.1, Y: 0.8, TIE: 0.1 }).pick(input)).toMatchObject({ label: "Y", costMicros: 3 });
  });
  it("is a tie when the top is TIE, unsure, or an unknown label", async () => {
    expect((await judge({ X: 0.3, Y: 0.3, TIE: 0.4 }).pick(input)).label).toBe("tie");
    expect((await judge({ X: 0.35, Y: 0.3 }).pick(input)).label).toBe("tie");
    expect((await judge({ Q: 0.99 }).pick(input)).label).toBe("tie");
  });
});
