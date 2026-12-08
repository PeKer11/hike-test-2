import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signIn = vi.fn();
const signUp = vi.fn();
const resend = vi.fn();
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { signInWithPassword: signIn, signUp, resend } }),
}));

import { AuthForm, cleanEmail, friendlyError } from "@/components/auth/AuthForm";

const assign = vi.fn();

beforeEach(() => {
  signIn.mockReset();
  signUp.mockReset();
  resend.mockReset();
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, origin: "http://x", replace: assign });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function fill(email: string, password: string) {
  // Set .value directly, like autofill does — no input event.
  (document.getElementById("email") as HTMLInputElement).value = email;
  (document.getElementById("password") as HTMLInputElement).value = password;
  fireEvent.submit(document.querySelector("form")!);
}

describe("AuthForm login", () => {
  it("sends values that autofill set without a typing event", async () => {
    signIn.mockResolvedValue({ error: null });
    render(<AuthForm mode="login" />);
    fill("a@b.com", "secret1");
    await waitFor(() =>
      expect(signIn).toHaveBeenCalledWith({ email: "a@b.com", password: "secret1" }),
    );
    expect(assign).toHaveBeenCalledWith("/app");
  });

  it("strips hidden direction marks, spaces and case from the email", async () => {
    signIn.mockResolvedValue({ error: null });
    render(<AuthForm mode="login" />);
    fill("‏ Ariel@X.com ", "secret1");
    await waitFor(() => expect(signIn).toHaveBeenCalled());
    expect(signIn.mock.calls[0][0].email).toBe("ariel@x.com");
    expect(cleanEmail("‫a@b.com‎")).toBe("a@b.com");
  });

  it("shows a friendly message and a forgot-password link on bad credentials", async () => {
    signIn.mockResolvedValue({ error: { code: "invalid_credentials", message: "Invalid login credentials" } });
    render(<AuthForm mode="login" />);
    fill("a@b.com", "wrong");
    expect(await screen.findByText("Wrong email or password.")).toBeTruthy();
    expect(screen.getByText("Forgot password?").getAttribute("href")).toBe("/forgot-password");
  });
});

describe("AuthForm signup", () => {
  it("says the email already has an account when identities is empty", async () => {
    signUp.mockResolvedValue({ data: { user: { identities: [] }, session: null }, error: null });
    render(<AuthForm mode="signup" />);
    (document.getElementById("confirmPassword") as HTMLInputElement).value = "secret1";
    fill("a@b.com", "secret1");
    expect(await screen.findByText(/already has an account/)).toBeTruthy();
  });
});

function signUpWith(email: string) {
  (document.getElementById("confirmPassword") as HTMLInputElement).value = "secret1";
  fill(email, "secret1");
}

const resendButton = () => screen.getByRole("button", { name: /resend/i }) as HTMLButtonElement;

describe("AuthForm confirmation email", () => {
  it("after sign-up names the email, locks the form and resends after 60 s", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    resend.mockResolvedValue({ error: null });
    render(<AuthForm mode="signup" />);
    signUpWith("new@b.com");

    expect(await screen.findByText(/new@b\.com/)).toBeTruthy();
    expect(screen.getByText(/Check spam/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Create account/ }) as HTMLButtonElement).disabled).toBe(true);
    // The sign-up email just went out: the same 60 s cooldown as Supabase.
    expect(resendButton().disabled).toBe(true);

    act(() => void vi.advanceTimersByTime(60_000));
    expect(resendButton().disabled).toBe(false);
    fireEvent.click(resendButton());
    await waitFor(() =>
      expect(resend).toHaveBeenCalledWith({
        type: "signup",
        email: "new@b.com",
        options: { emailRedirectTo: "http://x/auth/callback?next=/app" },
      }),
    );
    expect(await screen.findByText(/Only the newest link works/)).toBeTruthy();
    expect(resendButton().disabled).toBe(true);
    act(() => void vi.advanceTimersByTime(59_000));
    expect(resendButton().disabled).toBe(true);
    act(() => void vi.advanceTimersByTime(1_000));
    expect(resendButton().disabled).toBe(false);
  });

  it("offers Resend when login hits an unconfirmed email", async () => {
    signIn.mockResolvedValue({ error: { code: "email_not_confirmed", message: "Email not confirmed" } });
    resend.mockResolvedValue({ error: null });
    render(<AuthForm mode="login" />);
    fill("a@b.com", "secret1");
    expect(await screen.findByText(/Confirm your email first/)).toBeTruthy();
    fireEvent.click(resendButton());
    await waitFor(() => expect(resend).toHaveBeenCalledWith(expect.objectContaining({ type: "signup", email: "a@b.com" })));
    expect(assign).not.toHaveBeenCalled();
  });

  it("speaks Hebrew after sign-up", async () => {
    signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    render(<AuthForm mode="signup" lang="he" />);
    signUpWith("a@b.com");
    expect(await screen.findByText(/שלחנו קישור אישור אל \u2068a@b\.com\u2069/)).toBeTruthy();
    expect(screen.getByText(/בדקו בספאם/)).toBeTruthy();
    expect(screen.getByText("אפשר לשלוח שוב בעוד דקה")).toBeTruthy();
  });

  it("translates a link_expired code from the callback, in Hebrew", () => {
    render(<AuthForm mode="login" lang="he" initialError="link_expired" />);
    expect(screen.getByText(/הקישור פג או שכבר השתמשו בו/)).toBeTruthy();
    expect(screen.queryByText(/איפוס/)).toBeNull();
    expect(screen.getByText("שליחה חוזרת")).toBeTruthy();
  });

  it("shows email_confirmed as good news and unknown text as-is", () => {
    render(<AuthForm mode="login" initialError="email_confirmed" />);
    expect(screen.getByText(/email is confirmed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /resend/i })).toBeNull();
    cleanup();
    render(<AuthForm mode="login" initialError="Something odd" />);
    expect(screen.getByText("Something odd")).toBeTruthy();
  });

  it("names the seconds of a per-address cooldown, else about an hour", () => {
    const msg = "For security purposes, you can only request this after 42 seconds.";
    expect(friendlyError({ code: "over_email_send_rate_limit", message: msg })).toMatch(/42 seconds/);
    expect(friendlyError({ code: "over_email_send_rate_limit", message: msg }, "he")).toMatch(/42 שניות/);
    expect(friendlyError({ code: "over_email_send_rate_limit", message: "Email rate limit exceeded" })).toMatch(/about an hour/);
  });
});
