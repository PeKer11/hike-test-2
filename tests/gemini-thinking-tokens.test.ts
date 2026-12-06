import { describe, expect, it, vi } from "vitest";

const generateContent = vi.fn();
vi.mock("@google/genai", () => ({ GoogleGenAI: class { models = { generateContent }; } }));

import { callGemini } from "@/lib/llm/providers/gemini";

describe("callGemini metering", () => {
  it("counts thinking tokens as output", async () => {
    process.env.GEMINI_API_KEY = "test";
    generateContent.mockResolvedValue({ text: "{}", usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 100 } });
    const r = await callGemini({ model: "m", system: "s", user: "u", jsonSchema: {}, maxOutputTokens: 10, signal: new AbortController().signal, timeoutMs: 1000, taskName: "eval" });
    expect(r).toMatchObject({ inTok: 10, outTok: 105 });
  });
});
