"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import type { EmailOtpType } from "@supabase/supabase-js";

import { useAuthLang } from "@/lib/hooks/useAuthLang";
import { createClient } from "@/lib/supabase/client";

// Landing point for the link in Supabase's confirmation email. Three shapes
// reach us depending on which flow the email template uses:
//   #access_token=...&refresh_token=...  — implicit (the password-reset request
//                                          client), verified on Supabase's side
//   ?code=...                            — PKCE, what @supabase/ssr clients ask for;
//                                          Supabase has already confirmed the email
//                                          by the time it redirects here
//   ?token_hash=...&type=...             — an edited template ({{ .TokenHash }}),
//                                          which works in any browser
// A hash fragment is never sent to the server, so this has to run in the
// browser. Sign-up failures go to /login as short codes (link_expired,
// link_missing, email_confirmed) that the form translates.
export function AuthCallback() {
  const router = useRouter();
  const lang = useAuthLang();
  // React runs effects twice in dev; a confirmation token is single-use.
  const hasRun = useRef(false);

  useEffect(() => {
    if (hasRun.current) {
      return;
    }
    hasRun.current = true;

    async function complete() {
      const search = new URLSearchParams(window.location.search);
      // Only same-origin paths — an attacker-supplied absolute URL must not be
      // able to bounce a freshly authenticated user off-site.
      const nextParam = search.get("next");
      const next = nextParam && /^\/(?![\/\\])/.test(nextParam) ? nextParam : "/app";

      const hash = new URLSearchParams(window.location.hash.slice(1));
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      const code = search.get("code");
      const tokenHash = search.get("token_hash");
      const type = search.get("type") as EmailOtpType | null;

      const supabase = createClient();
      const isRecovery =
        type === "recovery" ||
        hash.get("type") === "recovery" ||
        next === "/reset-password";

      let failure: { code?: string; message: string } | null = null;
      // Sign-up only: what /login should say instead of the raw failure.
      let loginCode: string | null = null;

      if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        failure = error ?? null;
      } else if (code) {
        // The browser client already exchanges ?code= on startup
        // (detectSessionInUrl) and the PKCE verifier is single-use, so a second
        // exchangeCodeForSession here always fails. Wait for that run instead.
        const { error } = await supabase.auth.initialize();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
          failure = {
            message:
              error?.message ??
              "Open the link in the same browser you requested it from, or request a new one.",
          };
          // The verifier lives only in the browser that signed up, but Supabase
          // confirmed the email before redirecting: logging in by password works.
          loginCode = "email_confirmed";
        }
      } else if (tokenHash && type) {
        const { error } = await supabase.auth.verifyOtp({
          type,
          token_hash: tokenHash,
        });
        failure = error ?? null;
      } else {
        // Supabase reports a rejected link as an error in the hash or query too.
        const errorCode = hash.get("error_code") ?? search.get("error_code");
        const description = hash.get("error_description") ?? search.get("error_description");
        failure = {
          code: errorCode ?? undefined,
          message: description ?? "Confirmation link is missing its code.",
        };
        if (!errorCode && !description) loginCode = "link_missing";
      }

      if (failure) {
        if (isRecovery) {
          let message = failure.message;
          if (/expired|invalid/i.test(message)) {
            message =
              "This reset link expired or was already used. Request a new one below.";
          }
          router.replace(`/forgot-password?error=${encodeURIComponent(message)}`);
          return;
        }
        // A reused link fails even though this browser may already be signed in.
        const current = await supabase.auth.getSession();
        if (current?.data?.session) {
          router.refresh();
          router.replace(next);
          return;
        }
        if (!loginCode) {
          loginCode =
            failure.code === "otp_expired" || /expired|invalid/i.test(failure.message)
              ? "link_expired"
              : failure.message;
        }
        router.replace(`/login?error=${encodeURIComponent(loginCode)}`);
        return;
      }

      // The session cookie changed, so any cached server render is stale.
      router.refresh();
      router.replace(isRecovery ? "/reset-password" : next);
    }

    void complete();
  }, [router]);

  return (
    <p className="text-sm text-charcoal/70">{lang === "he" ? "בודקים את הקישור…" : "Checking your link…"}</p>
  );
}
