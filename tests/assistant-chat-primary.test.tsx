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

    // Round 58: a tap on a vibe sends it at once, together with whatever is already typed.
    fireEvent.change(input, { target: { value: "תביא טיול בסביבה כיפי" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "אוכל ושווקים" }));
    });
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

describe("the remembered attraction types", () => {
  const render_ = async (memory: { types: string[]; strict: boolean }) => {
    const sent: Array<Record<string, unknown>> = [];
    const puts: unknown[] = [];
    let saved = { ...memory, available: true };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/assistant/focus") {
        if (init?.method === "PUT") {
          const body = JSON.parse(String(init.body));
          puts.push(body);
          saved = { ...saved, ...body };
        }
        return new Response(JSON.stringify(saved));
      }
      if (url !== "/api/assistant") return new Response("{}");
      const body = JSON.parse(String(init!.body));
      sent.push(body);
      return new Response(JSON.stringify({ chatId: "c", reply: "בסדר", state: { origin: null, params: {}, candidates: [], chosen: [], limitsSettled: true }, action: null }));
    }));
    render(<AssistantChat lang="he" origin={null} isBuilding={false} onPlacesChange={() => {}} onBuild={() => {}} onFocusPlace={() => {}} walkReady={false} onStart={() => {}} onSetOrigin={() => {}} />);
    await act(async () => {});
    const box = screen.getByTestId("assistant-chat-box");
    const submit = async (text: string) => {
      fireEvent.change(box.querySelector("textarea")!, { target: { value: text } });
      await act(async () => {
        fireEvent.submit(box.querySelector("form")!);
      });
    };
    return { sent, puts, submit };
  };

  it("sends the tapped vibe's type as data, at once (round 58: a tap sends)", async () => {
    const { sent } = await render_({ types: [], strict: false });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "טבע ופארקים" }));
    });
    expect(sent[0]).toMatchObject({ primary: ["nature_parks"] });
  });

  it("shows what is remembered in an empty chat; ✕ sends [] and saves nothing", async () => {
    const { sent, puts, submit } = await render_({ types: ["nature_parks"], strict: false });
    const pill = screen.getByTestId("focus-pill");
    expect(pill.textContent).toContain("מועדף: טבע ופארקים");
    fireEvent.click(pill);
    expect(screen.queryByTestId("focus-pill")).toBeNull();
    await submit("טיול של שעה");
    expect(sent[0]).toMatchObject({ primary: [] });
    expect(puts).toEqual([]);
  });

  // Round 58: the attraction types live on the walk settings page (Planning defaults), not in the + sheet.
  it("saves the switch and the choice from the walk settings page", async () => {
    const puts: Array<Record<string, unknown>> = [];
    let saved = { types: ["viewpoints"], strict: false, available: true };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/assistant/focus") {
        if (init?.method === "PUT") {
          const body = JSON.parse(String(init.body));
          puts.push(body);
          saved = { ...saved, ...body };
        }
        return new Response(JSON.stringify(saved));
      }
      return new Response("{}");
    }));
    const { PrefsPage } = await import("@/components/PrefsPage");
    const { DEFAULT_WALK_SETTINGS } = await import("@/lib/types/walk-settings");
    render(<PrefsPage settings={DEFAULT_WALK_SETTINGS} onChange={() => {}} lang="he" />);
    const strict = await screen.findByRole("switch", { name: /רק הסוגים האלה/ });
    await act(async () => {
      fireEvent.click(strict);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "לשכוח את הבחירה" }));
    });
    expect(puts).toEqual([{ strict: true }, { types: [] }]);
  });
});
