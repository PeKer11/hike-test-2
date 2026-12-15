"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { LogoutButton } from "@/components/auth/LogoutButton";
import { PhotoCredits } from "@/components/shell/PhotoCredits";
import { PlanTopBar } from "@/components/shell/PlanTopBar";
import { SocialMeCards } from "@/components/social/SocialMeCards";
import { StandingFactsPanel } from "@/components/StandingFactsPanel";
import { WalkSettingsPanel } from "@/components/WalkSettingsPanel";
import { BTN, BTN_ALT } from "@/components/ui/panel-style";
import { useBackToClose } from "@/lib/hooks/useBackToClose";
import { setChoice } from "@/lib/theme/theme";
import { useResolvedTheme } from "@/lib/theme/useResolvedTheme";
import type { PlannerBridge } from "@/lib/shell/planner-bridge";
import { convertPace, paceUnitLabel } from "@/lib/utils/geo";
import { setUnits } from "@/lib/utils/units";
import { useUnits } from "@/lib/utils/use-units";
import { withWalkClient } from "@/lib/walks/walk-history";
import type { WalkSettings } from "@/lib/types/walk-settings";

const COPY = {
  en: {
    title: "Me",
    walking: "Walking",
    walkSettings: "Walk settings",
    back: "Back",
    walks: "walks",
    prefs: "Walking preferences",
    language: "Language",
    pace: "Default pace",
    paceLine: "Learned from your walks",
    units: "Distance units",
    unitsKm: "km",
    unitsMiles: "miles",
    account: "Account",
    changePassword: "Change password",
    display: "Display",
    dayNight: "Appearance",
    themeLabels: { light: "Day", dark: "Night" },
    remembers: "What Traike remembers",
    refresh: "Refresh the app",
    refreshLive: "A walk is live. Refresh anyway?",
    refreshConfirm: "Refresh",
    cancel: "Keep walking",
    credits: "Credits",
    logIn: "Log in",
    logout: { idle: "Log out", busy: "Logging out…" },
  },
  he: {
    title: "אני",
    walking: "הליכה",
    walkSettings: "הגדרות הליכה",
    back: "חזרה",
    walks: "הליכות",
    prefs: "העדפות הליכה ותצוגה",
    language: "שפת ממשק",
    pace: "קצב הליכה קבוע",
    paceLine: "נלמד מההליכות שלכם",
    units: "יחידות מרחק",
    unitsKm: "ק״מ",
    unitsMiles: "מיילים",
    account: "חשבון",
    changePassword: "החלפת סיסמה",
    display: "תצוגה",
    dayNight: "מצב תצוגה",
    themeLabels: { light: "יום", dark: "לילה" },
    remembers: "מה Traike זוכר",
    refresh: "רענון האפליקציה",
    refreshLive: "יש הליכה פעילה. לרענן בכל זאת?",
    refreshConfirm: "רענון",
    cancel: "ממשיכים ללכת",
    credits: "קרדיטים",
    logIn: "התחברות",
    logout: { idle: "יציאה", busy: "יוצאים…" },
  },
} as const;

const PRIMARY = BTN;

const Ico = ({ d, size = 23 }: { d: React.ReactNode; size?: number }) => (
  <svg className="ico" aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
const IC = {
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></>,
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
  rul: <path d="M3 15.5 15.5 3 21 8.5 8.5 21zM7 11.5l2 2M10 8.5l2 2M13 5.5l2 2" />,
  pace: <><circle cx="12" cy="13" r="8" /><path d="M12 13l3-3.5M10 3h4" /></>,
  sl: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  mem: <path d="M7 4h10v16l-5-3.6L7 20z" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3.5 7l8.5 6 8.5-6" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M16 7l3 3" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.6v.2" /></>,
  ref: <path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5" />,
};
const Chev = () => (
  <svg className="ico fl" aria-hidden width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 1 1.5 6l5 5" /></svg>
);

/** A two-way segmented choice for a Profile row (round 36). */
function Seg<T extends string>({ label, value, onChange, items }: { label: string; value: T; onChange: (id: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="r36-mseg">
      {items.map((it) => (
        <button key={it.id} type="button" role="radio" aria-checked={value === it.id} className={value === it.id ? "on" : ""} onClick={() => onChange(it.id)}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

type InnerPage = "walk" | "memory" | "credits" | null;

/** Me: account, display, walk settings, what Traike remembers, refresh, credits. */
export function MeView({
  lang,
  settings,
  bridge,
  signedIn,
  walkLive,
  suggestedPace = null,
}: {
  lang: "he" | "en";
  settings: WalkSettings | null;
  bridge: PlannerBridge;
  signedIn: boolean;
  walkLive: boolean;
  /** The pace (min/km) learned from the walker's walks, when the account has one. */
  suggestedPace?: number | null;
}) {
  const t = COPY[lang];
  const units = useUnits();
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [walkCount, setWalkCount] = useState<number | null>(null);
  const [page, setPage] = useState<InnerPage>(null);
  useBackToClose(page !== null, () => setPage(null), "traikeMePage");
  const theme = useResolvedTheme();

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void import("@/lib/supabase/client")
      .then(async ({ createClient }) => {
        const { data } = await createClient().auth.getUser();
        if (live) {
          setEmail(data.user?.email ?? null);
          const meta = data.user?.user_metadata as { full_name?: unknown; name?: unknown } | undefined;
          const given = typeof meta?.full_name === "string" ? meta.full_name : typeof meta?.name === "string" ? meta.name : null;
          setName(given && given.trim() ? given.trim() : null);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [signedIn]);

  // The walked count for the header stat; the same head-only count Home uses.
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void withWalkClient(async (client, userId) => (await import("@/lib/walks/saved-walks")).countMyWalkedWalks(client, userId)).then((n) => {
      if (live && typeof n === "number") setWalkCount(n);
    });
    return () => {
      live = false;
    };
  }, [signedIn]);

  const refresh = () => {
    // A live walk is saved on this device, so a reload is survivable, but never a surprise.
    if (walkLive && !confirming) {
      setConfirming(true);
      return;
    }
    window.location.reload();
  };

  const initials = (name ?? email) ? (name ?? email ?? "").trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("") : "";
  const row = (icon: React.ReactNode, label: React.ReactNode, end?: React.ReactNode) => (
    <>
      <span className="si">{icon}</span>
      <span className="t">{label}</span>
      {end}
    </>
  );
  const innerTitle = page === "walk" ? t.walkSettings : page === "memory" ? t.remembers : t.credits;

  return (
    <div dir={lang === "he" ? "rtl" : "ltr"} className="tk-me r36-me fixed inset-0 z-[900] overflow-y-auto font-app-sans lg:start-[72px]">
      <div className="r36-col">
        <PlanTopBar lang={lang} onCity={() => window.history.pushState(null, "", "/app?view=plan")} />
        <div className="r36-who">
          <span aria-hidden className="r36-ava">{initials || <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>}</span>
          <span className="r36-nm">
            <b>{name ?? t.title}</b>
            {walkCount !== null ? <span><em>{walkCount}</em> {t.walks}</span> : null}
          </span>
        </div>

        <div className="r36-grp">
          <div className="r36-card">
            <div className="r36-row">
              {row(<Ico d={IC.globe} />, t.language, (
                <Seg label={t.language} value={(settings?.uiLanguage === "auto" || !settings ? lang : settings.uiLanguage) as "en" | "he"} onChange={(id) => bridge.setSettings({ uiLanguage: id })} items={[{ id: "he", label: "עברית" }, { id: "en", label: "EN" }]} />
              ))}
            </div>
            <div className="r36-row">
              {row(<Ico d={IC.moon} />, t.dayNight, (
                <Seg label={t.dayNight} value={theme} onChange={(id) => setChoice(id)} items={[{ id: "light", label: t.themeLabels.light }, { id: "dark", label: t.themeLabels.dark }]} />
              ))}
            </div>
            {suggestedPace ? (
              <div className="r36-row">
                {row(<Ico d={IC.pace} />, <><span className="block">{t.pace}</span><span className="r36-sub">{t.paceLine}</span></>, <span className="v"><bdi>{Number(convertPace(suggestedPace, units).toFixed(1))}</bdi> {paceUnitLabel(lang, units)}</span>)}
              </div>
            ) : null}
            <div className="r36-row">
              {row(<Ico d={IC.rul} />, t.units, <Seg label={t.units} value={units} onChange={setUnits} items={[{ id: "km", label: t.unitsKm }, { id: "miles", label: t.unitsMiles }]} />)}
            </div>
          </div>
        </div>

        {(
          <div className="r36-grp">
            <h2>{t.walking}</h2>
            <div className="r36-card">
              {settings ? (
                <button type="button" className="r36-row" onClick={() => setPage("walk")}>{row(<Ico d={IC.sl} />, t.walkSettings, <span className="v"><Chev /></span>)}</button>
              ) : null}
              <button type="button" className="r36-row" onClick={() => setPage("memory")}>{row(<Ico d={IC.mem} />, t.remembers, <span className="v"><Chev /></span>)}</button>
            </div>
          </div>
        )}

        <div className="r36-grp">
          <h2>{t.account}</h2>
          <div className="r36-card">
            {signedIn && email ? <div className="r36-row">{row(<Ico d={IC.mail} />, <bdi dir="ltr" className="r36-mail">{email}</bdi>)}</div> : null}
            {signedIn ? (
              <Link href="/forgot-password" className="r36-row">{row(<Ico d={IC.key} />, t.changePassword, <span className="v"><Chev /></span>)}</Link>
            ) : null}
            <button type="button" className="r36-row" onClick={() => setPage("credits")}>{row(<Ico d={IC.info} />, t.credits, <span className="v"><Chev /></span>)}</button>
            {confirming ? (
              <div className="r36-confirm">
                <p>{t.refreshLive}</p>
                <div className="flex gap-2">
                  <button type="button" onClick={refresh} className={PRIMARY}>{t.refreshConfirm}</button>
                  <button type="button" onClick={() => setConfirming(false)} className={BTN_ALT}>{t.cancel}</button>
                </div>
              </div>
            ) : (
              <button type="button" className="r36-row" onClick={refresh}>{row(<Ico d={IC.ref} />, t.refresh)}</button>
            )}
          </div>
        </div>

        <SocialMeCards lang={lang} signedIn={signedIn} />

        <div className="r36-grp">
          {signedIn ? (
            <div className="r36-card"><LogoutButton className="r36-out" labels={t.logout} /></div>
          ) : (
            <div className="flex justify-center"><Link href="/login" className="tk-start-pill no-underline">{t.logIn}</Link></div>
          )}
        </div>
      </div>

      {page ? (
        <div className="r36-inner fixed inset-0 z-[910] overflow-y-auto lg:start-[72px]" dir={lang === "he" ? "rtl" : "ltr"} role="dialog" aria-label={innerTitle}>
          <div className="r36-col">
            <div className="r36-ih">
              <button type="button" aria-label={t.back} onClick={() => window.history.back()} className="r36-back">
                <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className="rtl:-scale-x-100"><path d="M15 5l-7 7 7 7" /></svg>
              </button>
              <h1>{innerTitle}</h1>
            </div>
            {page === "walk" && settings ? <WalkSettingsPanel settings={settings} onChange={(next) => bridge.setSettings(next)} lang={lang} defaultOpen /> : null}
            {page === "memory" ? <section aria-label={t.remembers}><StandingFactsPanel isSignedIn={signedIn} learnPreferences={settings?.preferenceLearningEnabled ?? false} lang={lang} defaultOpen /></section> : null}
            {page === "credits" ? (
              <section aria-label={t.credits} className="r36-credits">
                <p>
                  {lang === "he" ? (
                    <>
                מסלולים: © <bdi>openrouteservice</bdi> מאת <bdi>HeiGIT</bdi> | נתונים מ-<bdi>OpenStreetMap</bdi>, © תורמי <bdi>OpenStreetMap</bdi>. מזג אוויר: <bdi className="whitespace-nowrap">Open-Meteo</bdi>. מפות: <bdi>Google</bdi>.
                    </>
                  ) : (
                    "Route: © openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors. Weather: Open-Meteo. Maps: Google."
                  )}
                </p>
                <PhotoCredits lang={lang} />
              </section>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
