// The food chip says the main attraction type as data; the chat shows it as a pill the walker can remove.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: [] }) }), eq: () => ({ order: () => ({ limit: async () => ({ data: [] }) }), maybeSingle: async () => ({ data: null }) }) }) }) }),
}));

const { AssistantChat } = await import("@/components/assistant/AssistantChat");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const THEME = { kinds: ["market", "street_food", "meal", "cafe_sweets"], only: true };

describe("the main attraction type", () => {
  it("is sent as data by the chip, stays as a pill, and ✕ tells the server to remove it", async () => {
    const sent: Array<Record<string, unknown>> = [];
    let theme: unknown = THEME;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== "/api/assistant") return new Response("{}");
      sent.push(JSON.parse(String(init!.body)));
      return new Response(JSON.stringify({ chatId: "c", reply: "בסדר", state: { origin: null, params: theme ? { theme } : {}, candidates: [], chosen: [], limitsSettled: true }, action: null }));
    }));
    render(<AssistantChat lang="he" origin={null} isBuilding={false} onPlacesChange={() => {}} onBuild={() => {}} onFocusPlace={() => {}} walkReady={false} onStart={() => {}} onSetOrigin={() => {}} />);
    await act(async () => {});
    const box = screen.getByTestId("assistant-chat-box");
    const input = box.querySelector("textarea")!;
    const submit = async () => {
      await act(async () => {
        fireEvent.submit(box.querySelector("form")!);
      });
    };

    fireEvent.click(screen.getByRole("button", { name: "אוכל ושווקים" }));
    fireEvent.change(input, { target: { value: "תביא טיול בסביבה כיפי" } });
    await submit();
    expect(sent[0]).toMatchObject({ primary: ["food_markets"], message: "אני רוצה אוכל טוב ושווקים. תביא טיול בסביבה כיפי" });

    const pill = screen.getByRole("button", { name: "להסיר את סוג האטרקציה: אוכל ושווקים" });
    fireEvent.change(input, { target: { value: "עוד מקום" } });
    await submit();
    expect(sent[1]).not.toHaveProperty("primary");

    theme = undefined;
    fireEvent.click(pill);
    expect(screen.queryByRole("button", { name: /להסיר את סוג האטרקציה/ })).toBeNull();
    fireEvent.change(input, { target: { value: "תוסיף גן" } });
    await submit();
    expect(sent[2]).toMatchObject({ primary: [] });
  });
});
