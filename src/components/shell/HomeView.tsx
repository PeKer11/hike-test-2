"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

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
      return {
        name,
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
      return { name: t.backToWalk, geometry: null, total: 0, done: 0, legs: 0, subKm: null as number | null, subMin: null as number | null, pct: null, live: true, minLeft: null, kmLeft: null, arrival: null, snapshot: null, walk: null as SavedWalk | null };
    }
    if (last) {
      return { name: displayWalkTitle(last, lang), geometry: last.geometry ?? null, total: last.stops.length, done: 0, legs: 0, subKm: last.distanceM != null ? last.distanceM / 1000 : null, subMin: last.totalMin != null ? Math.round(last.totalMin) : null, pct: null, live: false, minLeft: null, kmLeft: null, arrival: null, snapshot: null, walk: last };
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

  const contextRow = (text: string) => (
    <button type="button" onClick={() => onNavigate("social")} className="r33-ctx">
      <span>{text}</span>
      <svg aria-hidden width="22" height="12" viewBox="0 0 22 12" className="r33-all">{ARROW}</svg>
    </button>
  );

  const arrow = <svg aria-hidden className="r34-arrow" width="22" height="12" viewBox="0 0 22 12">{ARROW}</svg>;
  const timeFmt = (d: Date) => d.toLocaleTimeString(lang === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

  const dateLine = new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-US", { weekday: "long", day: "numeric", month: "long" }).format(new Date(now));
  const ringPct = card && card.total > 0 ? Math.min(1, card.done / card.total) : 0;
  const RING_LEN = 2 * Math.PI * 25;
  const subLine = card
    ? [card.subKm != null ? `${convertKm(card.subKm, units).toFixed(1)} ${kmUnit}` : null, card.subMin != null ? `${card.subMin} ${t.min}` : null].filter(Boolean).join(", ")
    : "";
  const legCount = card?.legs ?? 0;
  const curLeg = card ? Math.min(card.done, Math.max(0, legCount - 1)) : 0;

  return (
    <div dir={dir} className={`r33-home font-app-sans fixed inset-0 z-[900] overflow-y-auto lg:start-[72px]${lang === "en" ? " r33-en" : ""}`}>
      <div className="r35-page">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="r35-art" src="/images/traike/band-walks-final.svg" alt="" aria-hidden />
        <div className="r33-col">
          <div className="r33-top">
            <span className="r33-wm">TRAIKE</span>
            <button type="button" onClick={() => onNavigate("plan")} className="r33-city" dir={dir}>
              <R58Icon name="pin" size="sm" />
              <span>{startLabel}</span>
              <R58Icon name="down" size="sm" />
            </button>
          </div>
          <div className="r35-hd">
            <p className="r35-date">{dateLine}</p>
            <h1 className="r33-hello" dir="auto">{greeting}</h1>
          </div>

          <section className="r33-strip" aria-label={t.planMyWalk}>
            <p>{t.whereToday}</p>
            <button type="button" onClick={() => onNavigate("plan")} className="r33-pill">
              <span>{t.planMyWalk}</span>
              <svg aria-hidden width="22" height="12" viewBox="0 0 22 12">{ARROW}</svg>
            </button>
          </section>

          {incomingRequest ? contextRow(socialCopy[lang].wantsToWalk(incomingRequest.otherName)) : walkingNames.length > 0 ? contextRow(socialCopy[lang].friendsWalking(walkingNames.join(lang === "he" ? " ו" : ", "))) : null}

          {card ? (
            <section aria-label={card.live ? t.underway : t.lastTitle}>
              <button type="button" className="r35-sh" onClick={() => onNavigate(card.live ? "walk" : "walks")}>
                <h2>{card.live ? t.underway : t.lastTitle}</h2>
                <svg aria-hidden className="r35-chev" width="9" height="16" viewBox="0 0 9 16"><path d="M8 1 1.5 8 8 15" /></svg>
              </button>
              <div className="r34-card r34-resume r35-wc" data-testid="home-last-walk">
                <button type="button" className="r34-resume-hit" onClick={openCard} aria-label={`${card.name}, ${card.live ? t.backToWalk : t.continueWalk}`} />
                {card.live ? (
                  <>
                    <span className="r35-wl">
                      <span className="r35-wn"><bdi>{plainTitle(card.name)}</bdi></span>
                      <svg aria-hidden className="r34-arrow" width="22" height="12" viewBox="0 0 22 12">{ARROW}</svg>
                    </span>
                    {card.minLeft !== null && card.kmLeft !== null && card.arrival ? (
                      <span className="r35-mx">
                        <span><i>{t.arrival}</i><b>{timeFmt(card.arrival)}</b></span>
                        <span><i>{t.time}</i><b>{card.minLeft}<small>{t.min}</small></b></span>
                        <span><i>{t.distance}</i><b>{convertKm(card.kmLeft, units).toFixed(1)}<small>{kmUnit}</small></b></span>
                      </span>
                    ) : null}
                    {legCount > 0 ? (
                      <span className="r35-legs" aria-hidden data-testid="home-legs">
                        {Array.from({ length: legCount }, (_, k) => (
                          <i key={k} className={k < curLeg ? "done" : k === curLeg ? "cur" : undefined}>{k === curLeg ? <em /> : null}</i>
                        ))}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="r35-row">
                    <span className="r35-txt">
                      <span className="r35-wv"><bdi>{plainTitle(card.name)}</bdi></span>
                      {subLine ? <span className="r35-ws">{subLine}</span> : null}
                    </span>
                    <span className="r35-ring" aria-hidden data-testid="home-ring">
                      <svg viewBox="0 0 58 58" width="58" height="58">
                        <circle className="tr" cx="29" cy="29" r="25" />
                        {ringPct > 0 ? <circle className="pr" cx="29" cy="29" r="25" strokeDasharray={`${(ringPct * RING_LEN).toFixed(1)} 400`} /> : null}
                      </svg>
                      <svg className="tri" width="18" height="20" viewBox="0 0 18 20"><path d="M2 2.2v15.6c0 .9 1 1.5 1.8 1L16.3 11c.7-.5.7-1.5 0-2L3.8 1.2C3 .7 2 1.3 2 2.2z" /></svg>
                    </span>
                  </span>
                )}
              </div>
            </section>
          ) : null}

          <div className="r34-duo">
            <button type="button" className="r34-card r34-qt" onClick={() => onNavigate("plan")}>
              <b>{t.own}</b>
              {arrow}
            </button>
            {exploreAvailable ? (
              <button type="button" className="r34-card r34-qt" onClick={() => { bridge.actions?.openExplore(); onNavigate("plan"); }}>
                <b>{t.around}</b>
                {arrow}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
