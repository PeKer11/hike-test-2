"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { ArrowIcon } from "@/components/ui/icons";
import { BTN } from "@/components/ui/panel-style";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { createClient } from "@/lib/supabase/client";

type AuthMode = "login" | "signup";

const FORM_COPY = {
  en: { email: "Email address", password: "Password", confirm: "Confirm password", forgot: "Forgot password?", login: "Continue", signup: "Create account", loggingIn: "Logging in…", creating: "Creating account…", noAccount: "No account yet? ", haveAccount: "Already have an account? ", signUpLink: "Sign up", logInLink: "Log in", enter: "Enter your email and password.", short: "Password must be at least 6 characters.", mismatch: "Passwords don't match.",
    checkInbox: (email: string) => `We sent a confirmation link to ${email}. Open it in any browser to finish signing up.`, spam: "Not there? Check spam.", resend: "Resend email", resending: "Sending…", resendWait: "You can resend in a minute", resent: "Sent again. Only the newest link works.", confirmFirst: "Confirm your email first. The link is in your inbox.", linkExpired: "This link expired or was already used. If you already confirmed, just log in. Otherwise, send a new one.", linkMissing: "This link is incomplete. Open it again from the email, or send a new one.", emailConfirmed: "Your email is confirmed. Log in with your password.", enterEmail: "Enter your email to resend.", wrong: "Something went wrong. Try again." },
  he: { email: "כתובת אימייל", password: "סיסמה", confirm: "אימות סיסמה", forgot: "שכחתם סיסמה?", login: "המשך", signup: "יצירת חשבון", loggingIn: "מתחברים…", creating: "יוצרים חשבון…", noAccount: "אין חשבון עדיין? ", haveAccount: "כבר יש חשבון? ", signUpLink: "הרשמה", logInLink: "התחברות", enter: "הזינו אימייל וסיסמה.", short: "הסיסמה צריכה להכיל לפחות 6 תווים.", mismatch: "הסיסמאות אינן זהות.",
    checkInbox: (email: string) => `שלחנו קישור אישור אל \u2068${email}\u2069. פתחו אותו בכל דפדפן כדי לסיים את ההרשמה.`, spam: "לא מוצאים? בדקו בספאם.", resend: "שליחה חוזרת", resending: "שולחים…", resendWait: "אפשר לשלוח שוב בעוד דקה", resent: "שלחנו שוב. רק הקישור האחרון תקף.", confirmFirst: "צריך קודם לאשר את האימייל. הקישור מחכה בתיבת הדואר.", linkExpired: "הקישור פג או שכבר השתמשו בו. אם כבר אישרתם, פשוט התחברו. אחרת, שלחו קישור חדש.", linkMissing: "הקישור לא שלם. פתחו אותו שוב מהמייל או שלחו קישור חדש.", emailConfirmed: "האימייל אושר. התחברו עם הסיסמה.", enterEmail: "הזינו אימייל כדי לשלוח שוב.", wrong: "משהו השתבש. נסו שוב." },
};

type Lang = keyof typeof FORM_COPY;

// Codes /auth/callback and the proxy put in ?error=; anything else is shown as-is.
const LINK_CODES = {
  link_expired: "linkExpired",
  link_missing: "linkMissing",
  email_confirmed: "emailConfirmed",
  email_not_confirmed: "confirmFirst",
  resent: "resent",
} as const;

// Codes after which the walker may need a fresh confirmation email.
const RESEND_CODES = new Set(["link_expired", "link_missing", "email_not_confirmed"]);

const SERVER_COPY = {
  en: {
    resetExpired: "Your reset link expired. Request a new one.",
    invalid_credentials: "Wrong email or password.",
    email_not_confirmed: "Confirm your email first — check your inbox for the link.",
    over_request_rate_limit: "Too many attempts. Wait a minute and try again.",
    emailsSeconds: (n: string) => `Too many emails sent recently. Try again in ${n} seconds.`,
    // Also fires when the project-wide hourly email quota is used up, so a
    // minute is not enough.
    emailsHour: "Too many emails sent recently. Try again in about an hour.",
    user_already_exists: "This email already has an account — log in instead.",
    email_address_not_authorized: "Our emails are still in test mode, so we can't send to this address. Try again soon.",
    sendFailed: "We couldn't send the email right now. Try again in a few minutes.",
    serverError: "Something went wrong. Try again.",
    same_password: "That's your current password. Choose a different one.",
    otp_expired: "This reset link expired or was already used. Request a new one.",
    reauthentication_needed: "For security, use a fresh reset link from your email.",
  },
  he: {
    resetExpired: "פג תוקף קישור האיפוס. בקשו קישור חדש.",
    invalid_credentials: "אימייל או סיסמה שגויים.",
    email_not_confirmed: "צריך קודם לאשר את האימייל. הקישור מחכה בתיבת הדואר.",
    over_request_rate_limit: "יותר מדי ניסיונות. חכו דקה ונסו שוב.",
    emailsSeconds: (n: string) => `נשלחו יותר מדי מיילים. נסו שוב בעוד ${n} שניות.`,
    emailsHour: "נשלחו יותר מדי מיילים. נסו שוב בעוד כשעה.",
    user_already_exists: "לאימייל הזה כבר יש חשבון. התחברו במקום.",
    email_address_not_authorized: "המיילים שלנו עדיין במצב בדיקה ואי אפשר לשלוח לכתובת הזו. נסו שוב בקרוב.",
    sendFailed: "לא הצלחנו לשלוח את המייל כרגע. נסו שוב בעוד כמה דקות.",
    serverError: "משהו השתבש. נסו שוב.",
    same_password: "זו הסיסמה הנוכחית. בחרו סיסמה אחרת.",
    otp_expired: "קישור האיפוס פג או שכבר השתמשו בו. בקשו קישור חדש.",
    reauthentication_needed: "מטעמי אבטחה, השתמשו בקישור איפוס חדש מהמייל.",
  },
};

interface AuthFormProps {
  mode: AuthMode;
  /** Language of the form's words (the screen around it reads the saved setting). */
  lang?: "he" | "en";
  /** Error carried over from the auth callback redirect. */
  initialError?: string;
}

// Brand tokens from DESIGN.md (see globals.css @theme) so these pages sit next
// to the landing page rather than looking like the generic app chrome.
const inputClasses =
  "h-[46px] w-full rounded-[6px] border-[1.5px] border-[var(--tk-ctl)] bg-cream px-3 text-[16px] font-semibold text-tk-ink focus:outline-2 focus:outline-offset-1 focus:outline-[var(--tk-ctl)]";

const labelClasses = "text-[14px] font-semibold text-tk-ink";

// Invisible direction marks that Hebrew text (WhatsApp, Gmail) puts around a
// pasted email; the browser rejects them and the user can't see why.
const INVISIBLE_MARKS = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\s]/g;

export function cleanEmail(raw: string): string {
  return raw.replace(INVISIBLE_MARKS, "").toLowerCase();
}

export function friendlyError(
  error: {
    code?: string;
    name?: string;
    status?: number;
    message: string;
  },
  lang: Lang = "en",
  /** True when the failed call was one that sends an email. */
  { sendsEmail = false }: { sendsEmail?: boolean } = {},
): string {
  const t = SERVER_COPY[lang];
  if (error.name === "AuthSessionMissingError") {
    return t.resetExpired;
  }
  // auth-js does not read the body of a 5xx: it arrives with no code and "{}" as
  // the message, so only the call site knows whether an email was being sent.
  if (error.status !== undefined && error.status >= 500) {
    return sendsEmail ? t.sendFailed : t.serverError;
  }
  // Status 0 is a request that never got an answer.
  if (error.status === 0) {
    return t.serverError;
  }
  switch (error.code) {
    case "invalid_credentials":
    case "email_not_confirmed":
    case "over_request_rate_limit":
    case "user_already_exists":
    case "email_address_not_authorized":
    case "same_password":
    case "otp_expired":
    case "reauthentication_needed":
      return t[error.code];
    case "over_email_send_rate_limit": {
      // The per-address cooldown names its seconds; the hourly quota does not.
      const seconds = /(\d+)\s*seconds?/.exec(error.message)?.[1];
      return seconds ? t.emailsSeconds(seconds) : t.emailsHour;
    }
    case "session_not_found":
    case "session_expired":
      return t.resetExpired;
    default:
      return error.message;
  }
}

export function AuthForm({ mode, initialError, lang = "en" }: AuthFormProps) {
  const t = FORM_COPY[lang];
  // Before hydration the browser would submit this form itself (GET, password in the URL).
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  // "Email confirmed" is good news, so it shows as a notice, not an error.
  const startsAsNotice = initialError === "email_confirmed";
  // Error and notice hold either a code (translated when shown, so the language
  // can still switch after mount) or a finished sentence.
  const [error, setError] = useState<string | null>(startsAsNotice ? null : (initialError ?? null));
  const [notice, setNotice] = useState<string | null>(startsAsNotice ? initialError : null);
  // The address a confirmation email went to (or must go to); shows the resend button.
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  // Signup succeeded but Supabase waits on the emailed link: the form locks.
  const [signedUp, setSignedUp] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);

  function say(message: string): string {
    if (message === "check_inbox") return t.checkInbox(pendingEmail ?? "");
    return message in LINK_CODES ? t[LINK_CODES[message as keyof typeof LINK_CODES]] : message;
  }

  // Supabase refuses a second email to one address within 60 s.
  function startCooldown() {
    setCoolingDown(true);
    setTimeout(() => setCoolingDown(false), 60_000);
  }

  async function handleResend() {
    const typed = formRef.current
      ? cleanEmail(String(new FormData(formRef.current).get("email") ?? ""))
      : "";
    const email = pendingEmail ?? typed;
    if (!email.includes("@")) {
      setError(t.enterEmail);
      return;
    }
    setError(null);
    setIsResending(true);
    try {
      const { error: resendError } = await createClient().auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/app`,
        },
      });
      if (resendError) {
        setError(friendlyError(resendError, lang, { sendsEmail: true }));
        return;
      }
      setPendingEmail(email);
      setNotice("resent");
      startCooldown();
    } catch {
      setError(t.wrong);
    } finally {
      setIsResending(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    // Read the DOM, not React state: autofill and password managers set the
    // value without a typing event, so state can still be empty.
    const form = new FormData(event.currentTarget);
    const email = cleanEmail(String(form.get("email") ?? ""));
    const password = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");

    if (!email.includes("@") || !password) {
      setError(t.enter);
      return;
    }
    if (mode === "signup" && password.length < 6) {
      setError(t.short);
      return;
    }
    if (mode === "signup" && password !== confirmPassword) {
      setError(t.mismatch);
      return;
    }

    setIsSubmitting(true);
    let navigating = false;

    try {
      const supabase = createClient();

      if (mode === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError?.code === "email_not_confirmed") {
          setPendingEmail(email);
          setError("email_not_confirmed");
          return;
        }
        if (signInError) {
          throw new Error(friendlyError(signInError, lang));
        }
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=/app`,
          },
        });
        if (signUpError) {
          throw new Error(friendlyError(signUpError, lang, { sendsEmail: true }));
        }
        if (data.user?.identities?.length === 0) {
          throw new Error(friendlyError({ code: "user_already_exists", message: "" }, lang));
        }
        if (!data.session) {
          // Lock the form so repeat taps don't burn the email quota; the email just went out.
          setPendingEmail(email);
          setSignedUp(true);
          setNotice("check_inbox");
          startCooldown();
          return;
        }
      }

      // Full load: the session cookie changed, so skip any cached client route.
      // Keep the spinner on until the browser leaves this page.
      navigating = true;
      // The auth pages leave history, so Back inside the app never lands on them.
      window.location.replace("/app");
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : t.wrong);
    } finally {
      if (!navigating) setIsSubmitting(false);
    }
  }

  const isSignup = mode === "signup";
  const canResend = pendingEmail !== null || (error !== null && RESEND_CODES.has(error));

  return (
    <form ref={formRef} method="post" onSubmit={handleSubmit} noValidate className="font-app-sans">
      <div className="space-y-3 border-b border-tk-hair px-4 py-3">
        <label className="block space-y-1.5">
          <span className={labelClasses}>{t.email}</span>
          <input type="email" name="email" id="email" dir="ltr" autoComplete="email" required className={inputClasses} />
        </label>

        <label className="block space-y-1.5">
          <span className={labelClasses}>{t.password}</span>
          <input type="password" name="password" id="password" dir="ltr" autoComplete={isSignup ? "new-password" : "current-password"} required className={inputClasses} />
        </label>

        {isSignup && (
          <label className="block space-y-1.5">
            <span className={labelClasses}>{t.confirm}</span>
            <input type="password" name="confirmPassword" id="confirmPassword" dir="ltr" autoComplete="new-password" required className={inputClasses} />
          </label>
        )}

        {!isSignup && (
          <Link replace href="/forgot-password" className="flex min-h-11 items-center text-[14px] font-semibold text-tk-ink underline">
            {t.forgot}
          </Link>
        )}

        {error && <p className="rounded-[6px] bg-terra/10 p-3 text-[14px] text-tk-check">{say(error)}</p>}

        {notice && (
          <p className="rounded-[6px] bg-skysoft/25 p-3 text-[14px] text-tk-ink">
            {say(notice)}
            {(notice === "check_inbox" || notice === "resent") && <> {t.spam}</>}
          </p>
        )}

        {canResend && (
          <button
            type="button"
            onClick={handleResend}
            disabled={isResending || coolingDown || !hydrated}
            className="flex min-h-11 items-center text-[14px] font-semibold text-tk-ink underline disabled:no-underline disabled:opacity-60"
          >
            {isResending ? t.resending : coolingDown ? t.resendWait : t.resend}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-[10px] px-4 pb-4 pt-[14px]">
        <button type="submit" disabled={isSubmitting || signedUp || !hydrated} className={`${BTN} w-full`}>
          {isSubmitting ? (
            <span className="inline-flex items-center justify-center gap-2" role="status">
              <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current/40 border-t-current" />
              {isSignup ? t.creating : t.loggingIn}
            </span>
          ) : (
            <>
              {isSignup ? t.signup : t.login}
              <ArrowIcon />
            </>
          )}
        </button>
        <p className="text-center text-[16px] text-tk-ink">
          {isSignup ? t.haveAccount : t.noAccount}
          <Link href={isSignup ? "/login" : "/signup"} className="font-semibold underline">
            {isSignup ? t.logInLink : t.signUpLink}
          </Link>
        </p>
      </div>
    </form>
  );
}
