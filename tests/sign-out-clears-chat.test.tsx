/** Round 6 review nit: signing out leaves no chat behind for the next person on the device. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: async () => ({ error: null }) } }) }));

import { LogoutButton } from "@/components/auth/LogoutButton";

const fake = (entries: Array<[string, string]>) => {
  const map = new Map(entries);
  return { map, api: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k), key: (i: number) => [...map.keys()][i] ?? null, get length() { return map.size; } } };
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("forgets the planner chat and the walk chats", async () => {
  const local = fake([["traike-assistant-chat", "c1"], ["other", "keep"]]);
  const session = fake([["traike-walk-chat:1", "[]"], ["traike-walk-chat:2", "[]"], ["other", "keep"]]);
  vi.stubGlobal("localStorage", local.api);
  vi.stubGlobal("sessionStorage", session.api);
  render(<LogoutButton />);
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect([...local.map.keys()]).toEqual(["other"]);
  expect([...session.map.keys()]).toEqual(["other"]);
});
