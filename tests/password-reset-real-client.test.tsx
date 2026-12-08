import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PasswordResetForm } from "@/components/auth/PasswordResetForm";

// No client mock: the error shape comes from the real auth-js, so a library
// change that breaks the message shows up here.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("shows send-failed when Supabase's mailer answers 500", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  const fetchStub = vi.fn<typeof fetch>(async () =>
    new Response(JSON.stringify({ error_code: "unexpected_failure", msg: "Error sending recovery email" }), { status: 500 }),
  );
  vi.stubGlobal("fetch", fetchStub);

  render(<PasswordResetForm mode="request" />);
  (document.getElementById("email") as HTMLInputElement).value = "a@b.com";
  fireEvent.submit(document.querySelector("form")!);

  expect(await screen.findByText("We couldn't send the email right now. Try again in a few minutes.")).toBeTruthy();
  expect(String(fetchStub.mock.calls[0][0])).toContain("/auth/v1/recover");
});
