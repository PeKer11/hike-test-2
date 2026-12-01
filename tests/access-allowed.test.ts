// Stroller / wheelchair routing turns on only from this chat, never from a remembered fact alone.
import { describe, expect, it } from "vitest";

import { EMPTY_STATE, type AssistantState } from "@/lib/assistant/state";
import { asState } from "@/lib/assistant/stored-state";
import { runTool } from "@/lib/assistant/tools";
import { accessAllowed } from "@/lib/walk/access-words";

describe("accessAllowed", () => {
  it("is false when nothing in this chat names a stroller", () => {
    expect(accessAllowed([{ role: "user", content: "a walk near the sea" }, { role: "assistant", content: "how long?" }], "an hour", false)).toBe(false);
  });
  it("is true when the newest message names it, or answers a question about it", () => {
    expect(accessAllowed([], "we have a stroller", false)).toBe(true);
    expect(accessAllowed([], "יש לנו עגלה", true)).toBe(true);
    expect(accessAllowed([{ role: "assistant", content: "לתכנן את ההליכה לעגלה?" }], "כן", false)).toBe(true);
  });
  it("an earlier message counts only until the walker turns the mode off", () => {
    const earlier = [{ role: "user", content: "with a stroller please" }, { role: "assistant", content: "done" }];
    expect(accessAllowed(earlier, "make it longer", false)).toBe(true);
    expect(accessAllowed(earlier, "make it longer", true)).toBe(false);
  });
});

describe("set_walk_params access", () => {
  const base = (extra: Partial<AssistantState> = {}): AssistantState => ({ ...EMPTY_STATE, params: {}, candidates: [], chosen: [], ...extra });

  it("refuses to turn it on when the chat did not ask, and changes nothing", async () => {
    const result = await runTool("set_walk_params", JSON.stringify({ access: "stroller", time_minutes: 60 }), base({ accessAllowed: false }));
    expect(result.state.params.access).toBeUndefined();
    expect(result.state.params.timeMinutes).toBeUndefined();
    expect(result.output).toContain("not done");
  });

  it("turns it on when allowed, and clears an earlier 'off'", async () => {
    const result = await runTool("set_walk_params", JSON.stringify({ access: "stroller" }), base({ accessAllowed: true, accessOff: true }));
    expect(result.state.params.access).toBe("stroller");
    expect(result.state.accessOff).toBeUndefined();
  });

  it("'off' is stored with the chat", () => {
    expect(asState({ ...base(), accessOff: true }).accessOff).toBe(true);
  });
});
