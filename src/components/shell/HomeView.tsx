"use client";

import { useEffect, useState } from "react";

import { useStartLabel } from "@/components/shell/LocationChip";
import { VIBES } from "@/components/route/plan-copy";
import { THEMES } from "@/components/assistant/AssistantChat";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";
import type { PlannerBridge, AppView } from "@/lib/shell/planner-bridge";
import { loadActiveWalk, takeAbandonedWalk, type ActiveWalkSnapshot } from "@/lib/walk/active-walk-store";
import { socialProfilesEnabled } from "@/lib/social/flag";
import { socialCopy } from "@/lib/social/copy";
import { presenceEnabled } from "@/lib/social/flag";
import { fetchWalkingNow } from "@/lib/social/presence";
import { getMyProfile } from "@/lib/social/profiles";
import { incomingPending, type WalkRequest } from "@/lib/social/walk-requests";
import { displayWalkTitle, withWalkClient } from "@/lib/walks/walk-history";
import { listRunsForWalks, recordRun } from "@/lib/walks/walk-runs";
import type { SavedWalk } from "@/lib/walks/saved-walks";

const COPY = {
  en: {
    suggestTitle: "Your walk in progress",
    lastTitle: "Last walk",
    stat: { km: "km", stops: "stops", done: "done" },
    routeBar: "Your walk",
    routeLast: "Last walk's stops",
    start: "Start",
    next: "Next",
    passed: "Passed",
    finish: "Finish",
    recent: "Saved & recent walks",
    allWalks: "All walks",
    walk: "Walk",
    route: "Route of",
    stopsWord: "stops",
    morning: "Good morning",
    afternoon: "Good afternoon",
    evening: "Good evening",
    newRoute: "New route",
    newRouteCta: "How much time do you have?",
    planMyWalk: "Plan my walk",
    own: "My own walk",
    noWalks: "No walks yet",
    myWalks: "My walks",
    myWalksLine: "Walked and saved",
    invite: "Invite a friend",
    inviteLine: "Walk together",
    continueWalk: "Continue walk",
    backToWalk: "Back to the walk",
    stops: (done: number, total: number) => `${done} of ${total} stops`,
    stopsLabel: "stops done",
    resume: "Continue",
    open: "Open",
    last: "Last walk",
    again: "Walk again",
    km: "km",
    min: "min",
    question: "What vibe are you in the mood for?",
    whereToday: "Where to today?",
    walksWord: "walks",
    hoursWord: "hours",
    vibeGroup: "Walk vibe",
  },
  he: {
    suggestTitle: "ההליכה שלכם בעיצומה",
    lastTitle: "ההליכה האחרונה",
    stat: { km: "ק״מ", stops: "תחנות", done: "הושלמו" },
    routeBar: "ההליכה שלכם",
    routeLast: "תחנות ההליכה האחרונה",
    start: "התחלה",
    next: "הבאה",
    passed: "עברתם",
    finish: "סיום",
    recent: "שמורים ואחרונים",
    allWalks: "לכל המסלולים",
    walk: "צא",
    route: "מסלול",
    stopsWord: "תחנות",
    morning: "בוקר טוב",
    afternoon: "צהריים טובים",
    evening: "ערב טוב",
    newRoute: "מסלול חדש",
    newRouteCta: "כמה זמן יש לכם?",
    planMyWalk: "תכנן לי הליכה",
    own: "הליכה משלי",
    noWalks: "עוד אין הליכות",
    myWalks: "ההליכות שלי",
    myWalksLine: "מה שהלכתם ושמרתם",
    invite: "הזמנת חבר",
    inviteLine: "הולכים ביחד",
    continueWalk: "המשך הליכה",
    backToWalk: "חזרה להליכה",
    stops: (done: number, total: number) => `${done} מתוך ${total} תחנות`,
    stopsLabel: "תחנות הושלמו",
    resume: "המשך",
    open: "פתיחה",
    last: "ההליכה האחרונה",
    again: "הולכים שוב",
    km: 'ק"מ',
    min: "דק׳",
    question: "איזו אווירה מתחשקת לכם?",
    whereToday: "לאן בא לכם היום?",
    walksWord: "הליכות",
    hoursWord: "שעות",
    vibeGroup: "אווירת המסלול",
  },
} as const;

function greetingKey(hour: number): "morning" | "afternoon" | "evening" {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

const ARROW = <path d="M21 6H2M7 1 2 6l5 5" />;

/** Banner order of the approved look; each is the vibe of the same id (its theme id is found by picture name). */
const BANNER_ORDER = ["viewpoints", "food", "must-see", "nature", "hidden"] as const;

/** Home (round 33 look): greeting, the vibe carousel, the one plan strip, the saved and recent walks as a price list, and the walker's totals. */
export function HomeView({
  greetingName,
  lang,
  bridge,
  walkLive,
  signedIn,
  requests = [],
  onNavigate,
}: {
  greetingName: string | null;
  lang: "he" | "en";
  bridge: PlannerBridge;
  walkLive: boolean;
  signedIn: boolean;
  /** Walk-together requests; an incoming one is the first context row. */
  requests?: readonly WalkRequest[];
  onNavigate: (view: AppView) => void;
}) {
  const t = COPY[lang];
  const units = useUnits();
  const [snapshot, setSnapshot] = useState<ActiveWalkSnapshot | null>(null);
  const [recent, setRecent] = useState<SavedWalk[]>([]);
  const [recentReady, setRecentReady] = useState(false);
  const [totals, setTotals] = useState<{ walks: number; minutes: number; km: number } | null>(null);
  const startLabel = useStartLabel(lang);
  const [hour, setHour] = useState(12);
  const [socialName, setSocialName] = useState<string | null>(null);
  const [walkingNames, setWalkingNames] = useState<string[]>([]);

  // Read on the client only: the server cannot know the time of day or this device's storage.
  useEffect(() => {
    setHour(new Date().getHours());
    // A walk closed mid-way is recorded now, the next time the app opens (signed out: nothing is written, the snapshot is dropped as before).
    // Not while a walk is live: its own End records it.
    const abandoned = walkLive ? null : takeAbandonedWalk();
    if (abandoned) void recordRun(abandoned.walkId, abandoned);
    setSnapshot(loadActiveWalk());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void withWalkClient(async (client, userId) => {
      const saved = await import("@/lib/walks/saved-walks");
      // A short page of rows: the last three walks, never the whole history.
      return saved.listMyWalks(client, userId, 3);
    }).then((rows) => {
      if (live && rows) setRecent(rows);
      if (live) setRecentReady(true);
    });
    return () => {
      live = false;
    };
  }, [signedIn]);

  // The totals block: finished runs of the walker's own walks. Nothing is shown unless it comes from these rows.
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void withWalkClient(async (client, userId) => {
      const saved = await import("@/lib/walks/saved-walks");
      const walks = await saved.listMyWalks(client, userId, 200);
      return listRunsForWalks(client, walks.map((w) => w.id));
    })
      .then((runs) => {
        if (!live || !runs) return;
        const done = runs.filter((r) => r.finishedAt !== null);
        setTotals({
          walks: done.length,
          minutes: done.reduce((n, r) => n + (r.minutes ?? 0), 0),
          km: done.reduce((n, r) => n + (r.distanceM ?? 0), 0) / 1000,
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [signedIn]);

  // The chosen social name wins over the account's first name (never the email).
  useEffect(() => {
    if (!signedIn || !socialProfilesEnabled()) return;
    let live = true;
    void withWalkClient((client, userId) => getMyProfile(client, userId)).then((p) => {
      if (live && p?.status === "ok") {
        setSocialName(p.profile.displayName);
        // Friends walking now: only when I share too (no lurking) and the feature is on.
        if (presenceEnabled() && p.profile.presenceAudience !== "off") {
          void fetchWalkingNow().then((r) => live && setWalkingNames(r.rows.slice(0, 3).map((x) => x.displayName)));
        }
      }
    });
    return () => {
      live = false;
    };
  }, [signedIn]);

  const incomingRequest = incomingPending(requests)[0];

  const done = snapshot ? snapshot.visitedIds.length : 0;
  const total = snapshot ? snapshot.plan.orderedAttractions.length : 0;
  const inProgress = walkLive || snapshot !== null;
  const greeting = `${t[greetingKey(hour)]}${socialName ?? greetingName ? `, ${socialName ?? greetingName}` : ""}`;
  const dir = lang === "he" ? "rtl" : "ltr";
  const kmUnit = units === "miles" ? distanceUnitLabel(lang, units) : t.km;
  const hours = totals ? Math.round(totals.minutes / 60) : 0;

  const contextRow = (text: string) => (
    <button type="button" onClick={() => onNavigate("social")} className="r33-ctx">
      <span>{text}</span>
      <svg aria-hidden width="8" height="12" viewBox="0 0 8 12" className="r33-all" style={{ width: 8, height: 12 }}><path d="M6.5 1 1.5 6l5 5" /></svg>
    </button>
  );

  const chevron = (
    <svg aria-hidden width="8" height="12" viewBox="0 0 8 12"><path d="M6.5 1 1.5 6l5 5" /></svg>
  );

  return (
    <div dir={dir} className={`r33-home font-app-sans fixed inset-0 z-[900] overflow-y-auto lg:start-[72px]${lang === "en" ? " r33-en" : ""}`}>
      <div className="r33-col">
        <div className="r33-top">
          <span className="r33-wm">TRAIKE</span>
          <button type="button" onClick={() => onNavigate("plan")} className="r33-city" dir={dir}>
            <svg aria-hidden width="12" height="8" viewBox="0 0 12 8"><path d="M1 1.5 6 6.5l5-5" /></svg>
            <span>{startLabel}</span>
          </button>
        </div>
        <h1 className="r33-hello" dir="auto">{greeting}</h1>

        {signedIn ? (
          <>
            <p className="r33-q">{t.question}</p>
            <div className="r33-rail" role="group" aria-label={t.vibeGroup} data-testid="home-vibes">
              {BANNER_ORDER.map((id) => {
                const vibe = VIBES.find((v) => v.id === id);
                const th = THEMES.find((x) => x.image.endsWith(`/${id}.jpg`));
                if (!vibe || !th) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      bridge.actions?.planWithTheme(th.id);
                      onNavigate("plan");
                    }}
                    className="r33-ban"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/images/traike/vibes-r33/${id}.jpg`} alt="" aria-hidden />
                    <span>{vibe[lang]}</span>
                  </button>
                );
              })}
            </div>
            <div className="r33-prog" aria-hidden />
          </>
        ) : null}

        <section className="r33-strip" aria-label={t.planMyWalk}>
          <p>{snapshot && !walkLive ? t.stops(done, total) : walkLive ? t.suggestTitle : t.whereToday}</p>
          <button
            type="button"
            onClick={() => {
              if (inProgress) {
                if (!walkLive && snapshot) bridge.actions?.resumeWalk(snapshot);
                onNavigate("walk");
              } else onNavigate("plan");
            }}
            className="r33-pill"
          >
            <span>{inProgress ? (walkLive ? t.backToWalk : t.continueWalk) : t.planMyWalk}</span>
            <svg aria-hidden width="22" height="12" viewBox="0 0 22 12">{ARROW}</svg>
          </button>
          {inProgress ? (
            <button type="button" onClick={() => onNavigate("plan")} className="sr-only">
              {t.planMyWalk}
            </button>
          ) : null}
        </section>

        {incomingRequest ? contextRow(socialCopy[lang].wantsToWalk(incomingRequest.otherName)) : walkingNames.length > 0 ? contextRow(socialCopy[lang].friendsWalking(walkingNames.join(lang === "he" ? " ו" : ", "))) : null}

        <section aria-label={t.recent}>
          {signedIn ? (
            <div className="r33-sec">
              <h2>{t.recent}</h2>
              <button type="button" onClick={() => onNavigate("walks")} className="r33-all">
                {t.allWalks}
                {chevron}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => onNavigate("walks")} className="r33-sec w-full text-start">
              <h2>{t.myWalks}</h2>
              <span className="r33-all" aria-hidden>{chevron}</span>
            </button>
          )}
          {signedIn ? (
            <div className="r33-list">
              {recent.map((w) => (
                <button key={w.id} type="button" className="r33-row" onClick={() => bridge.actions?.walkAgain(w)}>
                  <span className="t">
                    <b><bdi>{displayWalkTitle(w, lang)}</bdi></b>
                    {w.totalMin !== null ? <span>{Math.round(w.totalMin)} {t.min}</span> : null}
                  </span>
                  {w.distanceM !== null ? (
                    <span className="r33-km"><b>{convertKm(w.distanceM / 1000, units).toFixed(1)}</b><i>{kmUnit}</i></span>
                  ) : null}
                </button>
              ))}
              {recentReady && recent.length === 0 ? <p className="r33-empty">{t.noWalks}</p> : null}
            </div>
          ) : null}
        </section>

        {signedIn && totals && totals.walks > 0 ? (
          <section className="r33-stats" aria-label={t.myWalks}>
            <div>
              <p><b>{totals.walks}</b>{t.walksWord}</p>
              {hours >= 1 ? <p><b>{hours}</b>{t.hoursWord}</p> : null}
            </div>
            {totals.km > 0 ? <span className="r33-km xl"><b>{convertKm(totals.km, units).toFixed(1)}</b><i>{kmUnit}</i></span> : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
