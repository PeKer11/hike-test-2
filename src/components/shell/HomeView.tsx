"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { CoastScene } from "@/components/shell/CoastScene";
import { MiniRoute } from "@/components/walks/MiniRoute";
import { useResolvedTheme } from "@/lib/theme/useResolvedTheme";
import { R58Icon } from "@/components/ui/r58-icons";
import { useStartLabel } from "@/components/shell/LocationChip";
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
import { displayWalkTitle, stopsFromAttractions, titleForWalk, withWalkClient } from "@/lib/walks/walk-history";
import { recordRun } from "@/lib/walks/walk-runs";
import type { SavedWalk } from "@/lib/walks/saved-walks";

const COPY = {
  en: {
    underway: "Your walk is underway",
    lastTitle: "Last walk",
    morning: "Good morning",
    afternoon: "Good afternoon",
    evening: "Good evening",
    planMyWalk: "Plan my walk",
    own: "My own walk",
    around: "What's around",
    continueWalk: "Continue walk",
    backToWalk: "Back to the walk",
    stops: (done: number, total: number) => `${done} of ${total} stops`,
    stopsOnly: (total: number) => `${total} ${total === 1 ? "stop" : "stops"}`,
    arrival: "arrival",
    km: "km",
    min: "min",
    whereToday: "Where to today?",
    nextStop: "Next stop",
    distanceLeft: "Distance left",
    timeLeft: "Time left",
    planNew: "Plan a new walk",
    viewRoute: "View route",
    walkAgain: "Walk again",
    time: "Time",
    distance: "Distance",
  },
  he: {
    underway: "ההליכה שלכם בעיצומה",
    lastTitle: "ההליכה האחרונה",
    morning: "בוקר טוב",
    afternoon: "צהריים טובים",
    evening: "ערב טוב",
    planMyWalk: "תכנן לי הליכה",
    own: "הליכה משלי",
    around: "מה יש סביבי",
    continueWalk: "המשך הליכה",
    backToWalk: "חזרה להליכה",
    stops: (done: number, total: number) => `${done} מתוך ${total} תחנות`,
    stopsOnly: (total: number) => `${total} תחנות`,
    arrival: "הגעה",
    km: 'ק"מ',
    min: "דק׳",
    whereToday: "לאן בא לכם היום?",
    nextStop: "התחנה הבאה",
    distanceLeft: "מרחק שנותר",
    timeLeft: "זמן שנותר",
    planNew: "תכנון הליכה חדשה",
    viewRoute: "הצגת המסלול",
    walkAgain: "ללכת שוב",
    time: "זמן",
    distance: "מרחק",
  },
} as const;

function greetingKey(hour: number): "morning" | "afternoon" | "evening" {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

const ARROW = <path d="M21 6H2M7 1 2 6l5 5" />;

/** The route as a small line on the stone square, drawn from the route's own points (no map tiles). Without a route: the bare square. */
/** A walk title as shown: the Hebrew auto title joins its parts with a middle dot, which this look does not use. */
export const plainTitle = (n: string) => n.replace(/\s·\s/g, ", ");

export function RouteThumb({ geometry }: { geometry?: readonly { lat: number; lng: number }[] | null }) {
  let d = "";
  if (geometry && geometry.length >= 2) {
    const lat0 = geometry.reduce((n, p) => n + p.lat, 0) / geometry.length;
    const k = Math.cos((lat0 * Math.PI) / 180);
    const xs = geometry.map((p) => p.lng * k);
    const ys = geometry.map((p) => -p.lat);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const span = Math.max(maxX - minX, maxY - minY) || 1;
    const scale = 36 / span; // a 10px margin inside the 56px square
    const ox = 10 + (36 - (maxX - minX) * scale) / 2;
    const oy = 10 + (36 - (maxY - minY) * scale) / 2;
    const step = Math.max(1, Math.floor(geometry.length / 80));
    const idxs = geometry.map((_, i) => i).filter((i) => i % step === 0 || i === geometry.length - 1);
    d = idxs.map((j, n) => `${n === 0 ? "M" : "L"}${(ox + (xs[j] - minX) * scale).toFixed(1)} ${(oy + (ys[j] - minY) * scale).toFixed(1)}`).join("");
  }
  return (
    <span className="r34-thumb" data-testid="home-thumb" aria-hidden>
      {d ? (
        <svg viewBox="0 0 56 56" width="56" height="56"><path d={d} /></svg>
      ) : null}
    </span>
  );
}

/** Home (round 34 look): greeting, the one plan strip, the last (or live) walk as one card, and two shortcuts. */
export function HomeView({
  lang,
  bridge,
  walkLive,
  signedIn,
  requests = [],
  onNavigate,
}: {
  /** Kept for the shell's call; the round 34 greeting carries no name. */
  greetingName?: string | null;
  lang: "he" | "en";
  bridge: PlannerBridge;
  walkLive: boolean;
  signedIn: boolean;
  /** Walk-together requests; an incoming one is a context row under the strip. */
  requests?: readonly WalkRequest[];
  onNavigate: (view: AppView) => void;
}) {
  const t = COPY[lang];
  const units = useUnits();
  const [snapshot, setSnapshot] = useState<ActiveWalkSnapshot | null>(null);
  const [recent, setRecent] = useState<SavedWalk[]>([]);
  const startLabel = useStartLabel(lang);
  const [hour, setHour] = useState(12);
  const [now, setNow] = useState(() => Date.now());
  const [walkingNames, setWalkingNames] = useState<string[]>([]);
  const exploreAvailable = useSyncExternalStore(bridge.subscribe, () => bridge.getState().exploreAvailable, () => false);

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
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  // The last walk the walker started (signed in): one row is enough, the rest is on the Walks tab.
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void withWalkClient(async (client, userId) => {
      const saved = await import("@/lib/walks/saved-walks");
      return saved.listMyWalks(client, userId, 3);
    }).then((rows) => {
      if (live && rows) setRecent(rows);
    });
    return () => {
      live = false;
    };
  }, [signedIn]);

  // Friends walking now: only when I share too (no lurking) and the feature is on.
  useEffect(() => {
    if (!signedIn || !socialProfilesEnabled()) return;
    let live = true;
    void withWalkClient((client, userId) => getMyProfile(client, userId)).then((p) => {
      if (live && p?.status === "ok" && presenceEnabled() && p.profile.presenceAudience !== "off") {
        void fetchWalkingNow().then((r) => live && setWalkingNames(r.rows.slice(0, 3).map((x) => x.displayName)));
      }
    });
    return () => {
      live = false;
    };
  }, [signedIn]);

  const incomingRequest = incomingPending(requests)[0];
  const greeting = t[greetingKey(hour)];
  const dir = lang === "he" ? "rtl" : "ltr";
  const kmUnit = units === "miles" ? distanceUnitLabel(lang, units) : t.km;

  // The card: the walk in progress if there is one, else the most recent saved walk. Nothing at all if neither exists.
  const last = recent[0] ?? null;
  const card = (() => {
    if (snapshot) {
      const stops = snapshot.plan.orderedAttractions;
      const savedMatch = snapshot.walkId ? recent.find((w) => w.id === snapshot.walkId) : undefined;
      const name = savedMatch
        ? displayWalkTitle(savedMatch, lang)
        : titleForWalk(stopsFromAttractions(stops), new Date(snapshot.walkBeganAt ?? snapshot.startedAt), lang);
      const done = snapshot.visitedIds.length;
      const total = stops.length;
      const elapsed = (now - snapshot.startedAt) / 60000 + (snapshot.legOffsetMin ?? 0);
      const minLeft = Math.max(0, Math.round(snapshot.plan.totalMinutes - elapsed));
      const metersLeft = snapshot.plan.segments.slice(done).reduce((n, s) => n + s.distanceMeters, 0);
      const totalM = snapshot.plan.segments.reduce((n, sg) => n + sg.distanceMeters, 0);
      return {
        name,
        next: stops[done]?.name ?? null,
        distPct: totalM > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - metersLeft / totalM)))) : (total > 0 ? Math.round((100 * done) / total) : 0),
        geometry: snapshot.geometry,
        total,
        done,
        legs: snapshot.plan.segments.length,
        subKm: snapshot.plan.totalDistanceMeters / 1000 as number | null,
        subMin: Math.round(snapshot.plan.totalMinutes) as number | null,
        pct: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : null,
        live: walkLive,
        minLeft,
        kmLeft: metersLeft / 1000,
        arrival: new Date(now + minLeft * 60000),
        snapshot,
        walk: null as SavedWalk | null,
      };
    }
    if (walkLive) {
      return { name: t.backToWalk, next: null as string | null, distPct: 0, geometry: null, total: 0, done: 0, legs: 0, subKm: null as number | null, subMin: null as number | null, pct: null, live: true, minLeft: null, kmLeft: null, arrival: null, snapshot: null, walk: null as SavedWalk | null };
    }
    if (last) {
      return { name: displayWalkTitle(last, lang), next: null as string | null, distPct: 0, geometry: last.geometry ?? null, total: last.stops.length, done: 0, legs: 0, subKm: last.distanceM != null ? last.distanceM / 1000 : null, subMin: last.totalMin != null ? Math.round(last.totalMin) : null, pct: null, live: false, minLeft: null, kmLeft: null, arrival: null, snapshot: null, walk: last };
    }
    return null;
  })();

  const openCard = () => {
    if (!card) return;
    if (card.snapshot) {
      if (!walkLive) bridge.actions?.resumeWalk(card.snapshot);
      onNavigate("walk");
    } else if (walkLive) onNavigate("walk");
    else if (card.walk) {
      bridge.actions?.walkAgain(card.walk);
    }
  };

  const night = useResolvedTheme() === "dark";
  const row = (icon: "spark" | "nearby" | "walk", label: string, onClick: () => void, testId?: string) => (
    <button type="button" className="r58-line" onClick={onClick} data-testid={testId}>
      <R58Icon name={icon} />
      <span className="grow">{label}</span>
      <R58Icon name="next" size="sm" className="r58-fwd mute" />
    </button>
  );
  const contextRow = (text: string) => (
    <button type="button" onClick={() => onNavigate("social")} className="r58-line">
      <R58Icon name="user" />
      <span className="grow">{text}</span>
      <R58Icon name="next" size="sm" className="r58-fwd mute" />
    </button>
  );
  const timeFmt = (d: Date) => d.toLocaleTimeString(lang === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  const dateLine = new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-US", { weekday: "long", day: "numeric", month: "long" }).format(new Date(now));
  const legCount = card?.legs ?? 0;
  const subParts = card && !card.live ? [card.subKm != null ? `${convertKm(card.subKm, units).toFixed(1)} ${kmUnit}` : null, card.subMin != null ? `${card.subMin} ${t.min}` : null].filter(Boolean) : [];
  const arrowIcon = <R58Icon name="arrow" className="r58-fwd" />;
  const socialRow = incomingRequest
    ? contextRow(socialCopy[lang].wantsToWalk(incomingRequest.otherName))
    : walkingNames.length > 0
      ? contextRow(socialCopy[lang].friendsWalking(walkingNames.join(lang === "he" ? " ו" : ", ")))
      : null;
  const aroundOpen = () => {
    bridge.actions?.openExplore();
    onNavigate("plan");
  };
  const inProgress = card !== null && card.live;
  const resumable = card !== null && (card.live || card.snapshot !== null);
  return (
    <div dir={dir} className={`r33-home r58 r58-home font-app-sans fixed inset-0 z-[900] overflow-y-auto lg:start-[72px]${lang === "en" ? " r33-en" : ""}`}>
      <div className="r58-homepage">
        <div className="r33-col r58-homecol">
          <div className="r33-top">
            <span className="r33-wm">TRAIKE</span>
            <button type="button" onClick={() => onNavigate("plan")} className="r33-city" dir={dir}>
              <R58Icon name="pin" size="sm" />
              <span>{startLabel}</span>
              <R58Icon name="down" size="sm" />
            </button>
          </div>
          <div className="r58-hello">
            <p className="r58-date">{dateLine}</p>
            <h1 className="r33-hello" dir="auto">{greeting}</h1>
          </div>
          <div className="r58-homebody">
            {resumable && card ? (
              <article className="r58-resume" data-testid="home-last-walk" aria-label={card.live ? t.underway : t.lastTitle}>
                <div className="r58-between">
                  <div className="r58-grow">
                    <p className="r58-quiet">{card.next ? t.nextStop : card.live ? t.underway : t.lastTitle}</p>
                    <h2><bdi>{plainTitle(card.next ?? card.name)}</bdi></h2>
                  </div>
                  <button type="button" className="r58-minibtn" aria-label={t.viewRoute} onClick={() => onNavigate("walk")} data-testid="home-thumb">
                    <MiniRoute geometry={card.geometry} />
                  </button>
                </div>
                {legCount > 0 ? (
                  <div className="r58-journey" style={{ ["--progress" as string]: `${card.distPct}%` }} aria-hidden data-testid="home-legs">
                    <i />
                    {Array.from({ length: Math.min(Math.max(legCount + 1, 2), 6) }, (_, k) => <span key={k} />)}
                  </div>
                ) : null}
                {card.minLeft !== null && card.kmLeft !== null && card.arrival ? (
                  <div className="r58-stats">
                    <div><span className="r58-quiet">{t.distanceLeft}</span><strong><bdi>{convertKm(card.kmLeft, units).toFixed(1)}</bdi><span className="unit">{kmUnit}</span></strong></div>
                    <div><span className="r58-quiet">{t.timeLeft}</span><strong><bdi>{card.minLeft}</bdi><span className="unit">{t.min}</span></strong></div>
                    <div><span className="r58-quiet">{t.arrival}</span><strong><bdi>{timeFmt(card.arrival)}</bdi></strong></div>
                  </div>
                ) : null}
                <button type="button" className="r58-primary r58-cta" onClick={openCard} aria-label={card.live && !card.snapshot ? t.backToWalk : t.continueWalk}>
                  {card.live && !card.snapshot ? t.backToWalk : t.continueWalk}
                  {arrowIcon}
                </button>
              </article>
            ) : (
              <article className="r58-resume r58-start">
                <h2>{t.whereToday}</h2>
                <button type="button" onClick={() => onNavigate("plan")} className="r58-primary r58-cta">
                  {t.planMyWalk}
                  {arrowIcon}
                </button>
                {exploreAvailable ? (
                  <button type="button" className="r58-plain r58-own" onClick={aroundOpen}>
                    <R58Icon name="nearby" />
                    {t.around}
                    <R58Icon name="next" size="sm" className="r58-fwd mute" />
                  </button>
                ) : null}
              </article>
            )}
            {!resumable && last ? (
              <section className="r58-past" aria-label={t.lastTitle}>
                <button type="button" className="r58-plain r58-homeheading" onClick={() => onNavigate("walks")}>
                  {t.lastTitle}
                  <R58Icon name="next" size="sm" className="r58-fwd mute" />
                </button>
                <div className="r58-walkrow">
                  <button type="button" className="r58-hit" onClick={openCard} aria-label={`${plainTitle(card?.name ?? "")}, ${t.walkAgain}`}>
                    <span className="r58-minibtn"><MiniRoute geometry={card?.geometry} /></span>
                    <span className="r58-grow">
                      <h3><bdi>{plainTitle(card?.name ?? "")}</bdi></h3>
                      <span className="r58-meta">{subParts.map((x, i) => <span key={i}><bdi>{x}</bdi></span>)}</span>
                    </span>
                  </button>
                  <button type="button" className="r58-again" aria-label={t.walkAgain} title={t.walkAgain} onClick={openCard}>
                    <R58Icon name="walk" />
                  </button>
                </div>
              </section>
            ) : null}
            <div className="r58-homelinks">
              {socialRow}
              {inProgress || resumable ? row("spark", t.planNew, () => onNavigate("plan")) : null}
              {resumable && exploreAvailable ? row("nearby", t.around, aroundOpen) : null}
              {row("walk", t.own, () => onNavigate("plan"))}
            </div>
          </div>
        </div>
        <div className="r58-base"><CoastScene night={night} /></div>
      </div>
    </div>
  );
}
