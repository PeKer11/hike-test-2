import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { OWNER_RULES, OWNER_RULES_VERSION, ownerRulesBlock, ownerRulesEnabled, withOwnerRules } from "@/lib/ai-builder/owner-rules";
import { AI_BUILDER_SYSTEM } from "@/lib/ai-builder/prompt";
import { runAiBuild } from "@/lib/ai-builder/run";
import { ASSISTANT_SYSTEM } from "@/lib/assistant/prompt";

const corrections = readFileSync("tests/llm-eval/corrections.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; rules: string[] });

describe("owner rules sheet", () => {
  it("has unique ids, a source each, short lines and a bounded block", () => {
    expect(new Set(OWNER_RULES.map((r) => r.id)).size).toBe(OWNER_RULES.length);
    for (const r of OWNER_RULES) {
      expect(r.sources.length).toBeGreaterThan(0);
      expect(r.text.length).toBeLessThanOrEqual(160);
    }
    expect(ownerRulesBlock().length).toBeLessThanOrEqual(2000);
    expect(ownerRulesBlock()).toContain(OWNER_RULES_VERSION);
  });

  it("covers every correction in the corpus, and the corpus names its rules", () => {
    const cited = new Set(OWNER_RULES.flatMap((r) => r.sources));
    for (const c of corrections) {
      expect(cited.has(c.id), c.id).toBe(true);
      expect(c.rules.length, c.id).toBeGreaterThan(0);
      for (const id of c.rules) expect(OWNER_RULES.some((r) => r.id === id && r.sources.includes(c.id))).toBe(true);
    }
  });

  it("every server-enforced rule names a test file that exists", () => {
    for (const r of OWNER_RULES.filter((x) => x.enforced === "server")) {
      expect(r.test, r.id).toBeTruthy();
      expect(existsSync(r.test!), `${r.id} ${r.test}`).toBe(true);
    }
  });

  it("the hard rules are server-enforced", () => {
    const server = new Set(OWNER_RULES.filter((r) => r.enforced === "server").map((r) => r.id));
    for (const id of ["R1", "R2", "R3", "R6", "R7", "R8", "R12"]) expect(server.has(id), id).toBe(true);
  });
});

describe("OWNER_RULES_PROMPT flag", () => {
  it("is off by default: the system text is unchanged", () => {
    expect(ownerRulesEnabled({})).toBe(false);
    expect(withOwnerRules(AI_BUILDER_SYSTEM, {})).toBe(AI_BUILDER_SYSTEM);
    expect(withOwnerRules(ASSISTANT_SYSTEM, { OWNER_RULES_PROMPT: "off" })).toBe(ASSISTANT_SYSTEM);
  });

  it("appends the block when on", () => {
    expect(withOwnerRules("S", { OWNER_RULES_PROMPT: "1" })).toBe(`S\n\n${ownerRulesBlock()}`);
  });

  const choice = { provider: "openai", model: "m" } as never;
  const req = { origin: { lat: 0, lng: 0 }, reason: "t", params: {}, keep: [], pinnedIds: [], visitedIds: [] };
  const systemSent = async () => {
    const call = vi.fn().mockResolvedValue({ content: "x", inTok: 1, outTok: 1, toolCalls: [] });
    await runAiBuild(req, choice, undefined, call as never).catch(() => undefined);
    return call.mock.calls[0][0].messages[0].content as string;
  };

  it("the builder prompt carries the block only when the flag is on", async () => {
    vi.stubEnv("OWNER_RULES_PROMPT", "");
    expect(await systemSent()).not.toContain("Owner rules (v");
    vi.stubEnv("OWNER_RULES_PROMPT", "1");
    expect(await systemSent()).toContain(ownerRulesBlock());
    vi.unstubAllEnvs();
  });
});
