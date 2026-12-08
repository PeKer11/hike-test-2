import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reset = vi.fn();
const getUser = vi.fn();
const updateUser = vi.fn();
const exchange = vi.fn();
const initialize = vi.fn();
const getSession = vi.fn();
const verifyOtp = vi.fn();
const setSession = vi.fn();
const replace = vi.fn();
vi.mock("@/lib/supabase/client", () => ({
  createRecoveryRequestClient: () => ({ auth: { resetPasswordForEmail: reset } }),
  createClient: () => ({
    auth: {
      resetPasswordForEmail: reset,
      getUser,
      updateUser,
      exchangeCodeForSession: exchange,
      initialize,
      getSession,
      verifyOtp,
      setSession,
    },
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));

import { AuthCallback } from "@/components/auth/AuthCallback";
import { friendlyError } from "@/components/auth/AuthForm";
import { PasswordResetForm } from "@/components/auth/PasswordResetForm";

const assign = vi.fn();

beforeEach(() => {
  for (const m of [reset, getUser, updateUser, exchange, initialize, getSession, verifyOtp, setSession, replace, assign]) m.mockReset();
  vi.stubGlobal("location", { origin: "http://x", replace: assign, search: "", hash: "" });
  // AuthCallback reads the saved language.
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const submit = () => fireEvent.submit(document.querySelector("form")!);
const setVal = (id: string, v: string) => {
  (document.getElementById(id) as HTMLInputElement).value = v;
};

describe("PasswordResetForm request", () => {
  it("shows a rate-limit error instead of a fake success", async () => {
    reset.mockResolvedValue({ error: { code: "over_email_send_rate_limit", message: "x" } });
    render(<PasswordResetForm mode="request" />);
    setVal("email", "a@b.com");
    submit();
    expect(await screen.findByText(/Too many emails sent recently/)).toBeTruthy();
    expect(screen.queryByText(/we sent a reset link/)).toBeNull();
  });

  it("sends redirectTo with a '?' and shows the neutral notice", async () => {
    reset.mockResolvedValue({ error: null });
    render(<PasswordResetForm mode="request" />);
    setVal("email", "‏A@b.com");
    submit();
    expect(await screen.findByText(/we sent a reset link/)).toBeTruthy();
    expect(reset).toHaveBeenCalledWith("a@b.com", {
      redirectTo: "http://x/auth/callback?next=/reset-password",
    });
  });
});

describe("PasswordResetForm request when the mailer is broken or restricted", () => {
  it("shows the Hebrew send-failed text, never the raw English 500 or a success notice", async () => {
    // What auth-js really hands back for a 500: no code, and "{}" as the message.
    reset.mockResolvedValue({ error: new AuthRetryableFetchError("{}", 500) });
    render(<PasswordResetForm mode="request" lang="he" />);
    setVal("email", "a@b.com");
    submit();
    expect(await screen.findByText("לא הצלחנו לשלוח את המייל כרגע. נסו שוב בעוד כמה דקות.")).toBeTruthy();
    expect(screen.queryByText("{}")).toBeNull();
    expect(screen.queryByText(/אם קיים חשבון/)).toBeNull();
    // Nothing went out, so there is no wait: the button is back to "send".
    expect((screen.getByRole("button", { name: /שליחת קישור איפוס/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the Hebrew test-mode text for email_address_not_authorized", async () => {
    reset.mockResolvedValue({
      error: { code: "email_address_not_authorized", status: 400, message: "Email address not authorized" },
    });
    render(<PasswordResetForm mode="request" lang="he" />);
    setVal("email", "friend@gmail.com");
    submit();
    expect(
      await screen.findByText("המיילים שלנו עדיין במצב בדיקה ואי אפשר לשלוח לכתובת הזו. נסו שוב בקרוב."),
    ).toBeTruthy();
    expect(screen.queryByText(/אם קיים חשבון/)).toBeNull();
  });

  it("says send-failed for a 5xx only when the call sends an email", () => {
    const error = new AuthRetryableFetchError("{}", 500);
    expect(friendlyError(error, "he", { sendsEmail: true })).toBe(
      "לא הצלחנו לשלוח את המייל כרגע. נסו שוב בעוד כמה דקות.",
    );
    expect(friendlyError(error, "en", { sendsEmail: true })).toBe(
      "We couldn't send the email right now. Try again in a few minutes.",
    );
    // Sign-in and password update send nothing.
    expect(friendlyError(error, "he")).toBe("משהו השתבש. נסו שוב.");
    expect(friendlyError(error, "en")).toBe("Something went wrong. Try again.");
  });

  it("never shows the browser's raw text when the request got no answer", () => {
    const error = new AuthRetryableFetchError("Failed to fetch", 0);
    expect(friendlyError(error, "he", { sendsEmail: true })).toBe("משהו השתבש. נסו שוב.");
  });
});

describe("PasswordResetForm request success and resend wait", () => {
  it("names the typed address and counts the 60 s wait down on the button until it is enabled again", async () => {
    // shouldAdvanceTime lets findBy* poll while the clock is still ours to move.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    reset.mockResolvedValue({ error: null });
    render(<PasswordResetForm mode="request" lang="he" />);
    setVal("email", "‏Walker@Example.com");
    submit();

    expect(
      await screen.findByText(
        "אם קיים חשבון עם \u2068walker@example.com\u2069, שלחנו אליו קישור איפוס. לא הגיע תוך 2 דקות? בדקו בספאם. רק הקישור האחרון תקף.",
      ),
    ).toBeTruthy();

    const button = screen.getByRole("button") as HTMLButtonElement;
    expect(button.textContent).toContain("אפשר לשלוח שוב בעוד 60 שניות");
    expect(button.disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(button.textContent).toContain("אפשר לשלוח שוב בעוד 50 שניות");
    expect(button.disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(49_000);
    });
    expect(button.textContent).toContain("אפשר לשלוח שוב בעוד שנייה");

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    // The countdown stops its own timer.
    expect(vi.getTimerCount()).toBe(0);
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain("שליחת קישור איפוס");
    expect(button.textContent).not.toContain("אפשר לשלוח שוב");
  });
});

describe("PasswordResetForm update", () => {
  it("shows the expired message and no form without a session", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    render(<PasswordResetForm mode="update" />);
    expect(await screen.findByText(/invalid or expired/)).toBeTruthy();
    expect(screen.getByText("Request a new one").getAttribute("href")).toBe("/forgot-password");
  });

  it("maps same_password and goes to /app on success", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u" } } });
    updateUser.mockResolvedValueOnce({ error: { code: "same_password", message: "x" } });
    render(<PasswordResetForm mode="update" />);
    await waitFor(() => expect(screen.getByText("Save password")).toBeTruthy());
    setVal("password", "newpass1");
    setVal("confirmPassword", "newpass1");
    submit();
    expect(await screen.findByText(/current password/)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();

    updateUser.mockResolvedValueOnce({ error: null });
    submit();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/app"));
  });
});

function openCallback(search: string, hash = "") {
  vi.stubGlobal("location", { origin: "http://x", replace: assign, search, hash });
  render(<AuthCallback />);
}

describe("AuthCallback", () => {
  it("never exchanges the PKCE code a second time", async () => {
    initialize.mockResolvedValue({ error: null });
    getSession.mockResolvedValue({ data: { session: { user: {} } } });
    openCallback("?code=abc&next=/reset-password");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/reset-password"));
    expect(exchange).not.toHaveBeenCalled();
  });

  it("sends a failed reset to /forgot-password", async () => {
    initialize.mockResolvedValue({ error: null });
    getSession.mockResolvedValue({ data: { session: null } });
    openCallback("?code=abc&next=/reset-password");
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls[0][0]).toMatch(/^\/forgot-password\?error=/);
  });

  it("verifies a token_hash recovery link and lands on /reset-password", async () => {
    verifyOtp.mockResolvedValue({ error: null });
    openCallback("?next=/reset-password&sb_flow_id=x&token_hash=h&type=recovery");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/reset-password"));
    expect(verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "h" });
  });

  it("goes to /reset-password for type=recovery even without next", async () => {
    verifyOtp.mockResolvedValue({ error: null });
    openCallback("?token_hash=h&type=recovery");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/reset-password"));
  });

  it("shows the expired text for an otp_expired recovery link", async () => {
    verifyOtp.mockResolvedValue({ error: { message: "Email link is invalid or has expired" } });
    openCallback("?token_hash=h&type=recovery&next=/reset-password");
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(decodeURIComponent(replace.mock.calls[0][0])).toMatch(/\/forgot-password\?error=This reset link expired/);
  });

  it("rejects an off-site next", async () => {
    verifyOtp.mockResolvedValue({ error: null });
    openCallback("?token_hash=h&type=email&next=//evil.com");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app"));
  });

  it("confirms a sign-up token_hash link in any browser and lands on /app", async () => {
    verifyOtp.mockResolvedValue({ error: null });
    openCallback("?next=/app&token_hash=h&type=email");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app"));
    expect(verifyOtp).toHaveBeenCalledWith({ type: "email", token_hash: "h" });
  });

  it("sends an expired sign-up link to /login as link_expired, never 'reset'", async () => {
    verifyOtp.mockResolvedValue({ error: { code: "otp_expired", message: "Email link is invalid or has expired" } });
    getSession.mockResolvedValue({ data: { session: null } });
    openCallback("?next=/app&token_hash=h&type=email");
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls[0][0]).toBe("/login?error=link_expired");
  });

  it("goes to /app when a reused sign-up link fails but this browser is signed in", async () => {
    verifyOtp.mockResolvedValue({ error: { code: "otp_expired", message: "Email link is invalid or has expired" } });
    getSession.mockResolvedValue({ data: { session: { user: {} } } });
    openCallback("?next=/app&token_hash=h&type=email");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app"));
  });

  it("says the email is confirmed when a PKCE sign-up link opens in another browser", async () => {
    initialize.mockResolvedValue({ error: null });
    getSession.mockResolvedValue({ data: { session: null } });
    openCallback("?code=abc&next=/app");
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls[0][0]).toBe("/login?error=email_confirmed");
  });

  it("reads otp_expired from the hash", async () => {
    openCallback("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls[0][0]).toBe("/login?error=link_expired");
  });

  it("calls a link with no code link_missing", async () => {
    openCallback("?next=/app");
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls[0][0]).toBe("/login?error=link_missing");
  });
});
