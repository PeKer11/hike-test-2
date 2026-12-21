"use client";

import Link from "next/link";

import { AuthForm } from "@/components/auth/AuthForm";
import { PasswordResetForm } from "@/components/auth/PasswordResetForm";
import { InstallApp } from "@/components/pwa/InstallApp";
import { CoastScene } from "@/components/shell/CoastScene";
import { Switcher } from "@/components/ui/r58";
import { setChoice } from "@/lib/theme/theme";
import { useResolvedTheme } from "@/lib/theme/useResolvedTheme";
import { useAuthLang } from "@/lib/hooks/useAuthLang";

export type AuthMode = "login" | "signup" | "forgot" | "reset";

const COPY = {
  en: {
    login: "Sign in to Traike",
    signup: "Create your account",
    forgot: "Reset your password",
    reset: "Choose a new password",
    skip: "Skip, try first",
    welcome: "Walks built around you",
    welcomeLine: "Save routes, sync live walks & share stops.",
    forgotStrip: "Forgot your password?",
    forgotLine: "We'll email you a link to choose a new one.",
    resetStrip: "Almost there",
    resetLine: "At least 6 characters. You'll be signed in.",
    appearance: "Appearance",
    themeLabels: { light: "Day", dark: "Night" },
  },
  he: {
    login: "התחברות לטרייק",
    signup: "יצירת חשבון",
    forgot: "איפוס סיסמה",
    reset: "בחירת סיסמה חדשה",
    skip: "דלג, נסה קודם",
    welcome: "מסלולים שנבנים סביבך",
    welcomeLine: "שמרו מסלולים, סנכרנו הליכות ושתפו תחנות.",
    forgotStrip: "שכחתם סיסמה?",
    forgotLine: "נשלח אליכם קישור לבחירת סיסמה חדשה.",
    resetStrip: "כמעט שם",
    resetLine: "לפחות 6 תווים. תיכנסו אוטומטית.",
    appearance: "מצב תצוגה",
    themeLabels: { light: "יום", dark: "לילה" },
  },
} as const;

/** One shared sign-in shell. The same animated shoreline as Home sits above
 * the form on a phone and beside it on a wide display. */
export function AuthScreen({ mode, initialError }: { mode: AuthMode; initialError?: string }) {
  const lang = useAuthLang();
  const t = COPY[lang];
  const theme = useResolvedTheme();
  const strip =
    mode === "forgot" ? { title: t.forgotStrip, line: t.forgotLine } : mode === "reset" ? { title: t.resetStrip, line: t.resetLine } : { title: t.welcome, line: t.welcomeLine };
  return (
    <main className="r58 r58-auth min-h-screen w-full bg-cream font-app-sans text-charcoal lg:flex lg:items-center lg:justify-center lg:py-10">
      <div className="mx-auto flex min-h-screen w-full max-w-[440px] flex-col md:max-w-[480px] md:border-x md:border-tk-hair lg:min-h-[600px] lg:max-w-[960px] lg:flex-row lg:overflow-hidden lg:border lg:border-[var(--tk-ctl)] lg:shadow-[0_4px_0_var(--tk-lip)]">
        <header className="relative isolate h-[294px] shrink-0 overflow-hidden bg-cream px-4 pb-4 pt-[max(14px,env(safe-area-inset-top))] lg:h-auto lg:w-1/2 lg:px-6 lg:pb-6 lg:pt-6">
          <div className="r58-auth-coast"><CoastScene night={theme === "dark"} /></div>
          <noscript>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/traike/band-login.svg" alt="" aria-hidden className="absolute inset-0 -z-10 h-full w-full object-cover object-top dark:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/traike/band-login-night.svg" alt="" aria-hidden className="absolute inset-0 -z-10 hidden h-full w-full object-cover object-top dark:block" />
            <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-[46%] bg-gradient-to-b from-transparent to-cream lg:hidden" />
          </noscript>
          <div dir="ltr" className="flex h-9 items-center justify-between gap-2">
            <Link href="/" className="w-fit text-[#FFF7EC] [text-shadow:0_1px_10px_rgba(60,20,6,0.55)]">
              <span className="r33-wm">TRAIKE</span>
            </Link>
            <Link
              href="/app"
              dir={lang === "he" ? "rtl" : "ltr"}
              className="tk-champagne flex h-9 min-w-0 max-w-[64%] items-center gap-2 py-[5px] pe-[15px] ps-3 text-[16px] leading-none tracking-[0.02em]"
            >
              <span aria-hidden className="tk-champagne-ring" />
              <span className="truncate">{t.skip}</span>
            </Link>
          </div>

          <div className="flex h-[calc(100%-36px)] flex-col items-center justify-between text-center">
            <div className="flex w-full items-center gap-3 rounded-[6px] border border-tk-hair bg-paper px-3 py-2 text-start shadow-[0_2px_0_var(--tk-lip)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/traike/guide-avatar.jpg" alt="" className="h-[46px] w-[46px] shrink-0 rounded-full border-2 border-[var(--tk-ctl)] object-cover object-[50%_8%] dark:hidden" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/traike/guide-avatar-night.jpg" alt="" className="hidden h-[46px] w-[46px] shrink-0 rounded-full border-2 border-[var(--tk-ctl)] object-cover object-[50%_8%] dark:block" />
              <div>
                <p className="text-[16px] font-semibold leading-[1.42] text-tk-ink">{strip.title}</p>
                <p className="text-[14px] leading-[1.3] text-tk-sage">{strip.line}</p>
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 bg-cream lg:flex lg:w-1/2 lg:flex-col lg:justify-center">
          <h1 dir="auto" className="mt-16 font-display text-[28px] font-normal leading-[1.12] text-[#FFF7EC] [text-shadow:0_1px_12px_rgba(50,16,4,0.6)] lg:mt-[196px] lg:text-[32px]">
            {t[mode]}
          </h1>
          {mode === "forgot" || mode === "reset" ? (
            <PasswordResetForm mode={mode === "forgot" ? "request" : "update"} initialError={initialError} lang={lang} />
          ) : (
            <AuthForm mode={mode} initialError={initialError} lang={lang} />
          )}
          <div className="r58-authinstall"><InstallApp lang={lang} /></div>
          <div className="r58-line r58-auththeme">
            <span className="grow">{t.appearance}</span>
            <Switcher label={t.appearance} value={theme} onChange={(id) => setChoice(id)} items={[{ id: "light", label: t.themeLabels.light, aria: "Light" }, { id: "dark", label: t.themeLabels.dark, aria: "Dark" }]} />
          </div>
        </div>
      </div>
    </main>
  );
}
