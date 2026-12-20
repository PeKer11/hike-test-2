"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { LogoutButton } from "@/components/auth/LogoutButton";
import { Group, GroupTitle, Line, Meta, Sheet, Switcher } from "@/components/ui/r58";
import { R58Icon, type R58IconName } from "@/components/ui/r58-icons";
import { PrefsPage } from "@/components/PrefsPage";
import { PhotoCredits } from "@/components/shell/PhotoCredits";
import { PlanTopBar } from "@/components/shell/PlanTopBar";
import { InstallApp } from "@/components/pwa/InstallApp";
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
    rememberEmpty: "Nothing saved yet",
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
    rememberEmpty: "עדיין לא נשמר כלום",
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
  const initialPage = useSearchParams()?.get("page") === "walk" ? "walk" : null;
  const [page, setPage] = useState<InnerPage>(initialPage);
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
  const openCredits = page === "credits";
  const openMemory = page === "memory";
  const dir = lang === "he" ? "rtl" : "ltr";
  const closeSheet = () => window.history.back();
  const lineLink = (icon: R58IconName, label: React.ReactNode, onClick: () => void, testId?: string) => <Line icon={icon} label={label} onClick={onClick} testId={testId} />;
  return (
    <div dir={dir} className="tk-me r36-me r58 r58-me fixed inset-0 z-[900] overflow-y-auto font-app-sans lg:start-[72px]">
      <div className="r36-col">
        <PlanTopBar lang={lang} onCity={() => window.history.pushState(null, "", "/app?view=plan")} />
        <div className="r58-whoami">
          <span aria-hidden className="r58-initial">{initials || <R58Icon name="user" />}</span>
          <div>
            <h1>{name ?? t.title}</h1>
            {walkCount !== null ? <Meta items={[<><bdi>{walkCount}</bdi> {t.walks}</>]} /> : null}
          </div>
        </div>
        <Group icons>
          <Line icon="globe" label={t.language} tail={<Switcher label={t.language} value={(settings?.uiLanguage === "auto" || !settings ? lang : settings.uiLanguage) as "en" | "he"} onChange={(id) => bridge.setSettings({ uiLanguage: id })} items={[{ id: "he", label: "עברית" }, { id: "en", label: "EN" }]} />} />
          <Line icon={theme === "dark" ? "moon" : "sun"} label={t.dayNight} tail={<Switcher label={t.dayNight} value={theme} onChange={(id) => setChoice(id)} items={[{ id: "light", label: t.themeLabels.light }, { id: "dark", label: t.themeLabels.dark }]} />} />
          {suggestedPace ? <Line icon="clock" label={<><span className="block">{t.pace}</span><span className="r58-quiet">{t.paceLine}</span></>} value={<><bdi>{Number(convertPace(suggestedPace, units).toFixed(1))}</bdi> {paceUnitLabel(lang, units)}</>} /> : null}
          <Line icon="rule" label={t.units} tail={<Switcher label={t.units} value={units} onChange={setUnits} items={[{ id: "km", label: t.unitsKm }, { id: "miles", label: t.unitsMiles }]} />} />
          <InstallApp lang={lang} />
        </Group>

        <GroupTitle>{t.walking}</GroupTitle>
        <Group icons>
          {settings ? lineLink("tune", t.walkSettings, () => setPage("walk"), "me-walk-settings") : null}
          {lineLink("save", t.remembers, () => setPage("memory"), "me-memory")}
        </Group>

        <GroupTitle>{t.account}</GroupTitle>
        <Group icons>
          {signedIn && email ? <Line icon="mail" label={<bdi dir="ltr" className="r36-mail">{email}</bdi>} /> : null}
          {signedIn ? <Link href="/forgot-password" className="r58-line" data-testid="me-change-password"><R58Icon name="key" /><span className="grow">{t.changePassword}</span><R58Icon name="next" size="sm" className="r58-fwd mute" /></Link> : null}
          {lineLink("info", t.credits, () => setPage("credits"), "me-credits")}
          {confirming ? (
            <div className="r36-confirm r58-confirm">
              <p>{t.refreshLive}</p>
              <div className="flex gap-2">
                <button type="button" onClick={refresh} className="r58-primary">{t.refreshConfirm}</button>
                <button type="button" onClick={() => setConfirming(false)} className="r58-chipbtn">{t.cancel}</button>
              </div>
            </div>
          ) : (
            lineLink("refresh", t.refresh, refresh)
          )}
        </Group>
        <SocialMeCards lang={lang} signedIn={signedIn} />
        <div className="r58-signout">
          {signedIn ? <LogoutButton className="r58-plain r36-out" labels={t.logout} /> : <Link href="/login" className="r58-primary">{t.logIn}</Link>}
        </div>
      </div>

      {page === "walk" && settings ? (
        <div className="r36-inner r58-inner fixed inset-0 z-[910] overflow-y-auto lg:start-[72px]" dir={dir} role="dialog" aria-label={t.walkSettings}>
          <div className="r36-col">
            <div className="r58-headrow">
              <button type="button" className="r58-plain" aria-label={t.back} onClick={() => window.history.back()} data-testid="me-back">
                <R58Icon name="next" size="sm" className="r58-back" />
                {lang === "he" ? "פרופיל" : "Me"}
              </button>
            </div>
            <PrefsPage settings={settings} onChange={(next) => bridge.setSettings(next)} lang={lang} />
          </div>
        </div>
      ) : null}

      <Sheet open={openMemory} onClose={closeSheet} title={t.remembers} closeLabel={t.back} dir={dir} testId="memory-sheet">
        <section aria-label={t.remembers}><StandingFactsPanel isSignedIn={signedIn} learnPreferences={settings?.preferenceLearningEnabled ?? false} lang={lang} defaultOpen emptyText={t.rememberEmpty} /></section>
      </Sheet>
      <Sheet open={openCredits} onClose={closeSheet} title={t.credits} closeLabel={t.back} dir={dir} testId="credits-sheet">
        <section aria-label={t.credits} className="r36-credits r58-credits">
          <p>
            {lang === "he" ? (
              <>
                מסלולים: © <bdi>openrouteservice</bdi> מאת <bdi>HeiGIT</bdi>; נתונים מ-<bdi>OpenStreetMap</bdi>, © תורמי <bdi>OpenStreetMap</bdi>. מזג אוויר: <bdi className="whitespace-nowrap">Open-Meteo</bdi>. מפות: <bdi>Google</bdi>.
              </>
            ) : (
              "Route: © openrouteservice.org by HeiGIT; Map data © OpenStreetMap contributors. Weather: Open-Meteo. Maps: Google."
            )}
          </p>
          <PhotoCredits lang={lang} />
        </section>
      </Sheet>
    </div>
  );
}
