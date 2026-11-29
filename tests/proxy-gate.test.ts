import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const updateSession = vi.fn();
vi.mock("@/lib/supabase/session", () => ({ updateSession: (req: NextRequest) => updateSession(req) }));

import proxy from "@/proxy";

function withUser(user: Record<string, unknown> | null) {
  const response = NextResponse.next();
  response.cookies.set("sb-rotated", "v");
  updateSession.mockResolvedValue({ response, user });
}

const open = (path: string) => proxy(new NextRequest(`https://traike.test${path}`));

beforeEach(() => {
  updateSession.mockReset();
  // The proxy does nothing without both Supabase variables.
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/app gate", () => {
  it("sends a signed-in but unconfirmed user to /login, keeping rotated cookies", async () => {
    withUser({ id: "u", email_confirmed_at: null });
    const res = await open("/app");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://traike.test/login?error=email_not_confirmed");
    expect(res.cookies.get("sb-rotated")?.value).toBe("v");
  });

  it("lets a confirmed user in", async () => {
    // Also what an auto-confirmed user looks like when "Confirm email" is off.
    withUser({ id: "u", email_confirmed_at: "2026-11-29T10:00:00Z" });
    const res = await open("/app/route");
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });

  it("sends a signed-out visitor to plain /login", async () => {
    withUser(null);
    const res = await open("/app");
    expect(res.headers.get("location")).toBe("https://traike.test/login");
  });

  it("leaves public pages alone even for an unconfirmed user", async () => {
    withUser({ id: "u", email_confirmed_at: null });
    const res = await open("/login");
    expect(res.headers.get("location")).toBeNull();
  });
});
