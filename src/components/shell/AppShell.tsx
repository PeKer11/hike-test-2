"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { HomeView } from "@/components/shell/HomeView";
import { MeView } from "@/components/shell/MeView";
import { SocialView } from "@/components/social/SocialView";
import { Rail } from "@/components/shell/Rail";
import { navTarget } from "@/components/shell/nav";
import { TabBar } from "@/components/shell/TabBar";
import { Splash } from "@/components/shell/Splash";
import { WalkingBar } from "@/components/shell/WalkingBar";
import { shellLang } from "@/components/shell/useShellLang";
import { ScreenBoundary } from "@/components/ui/ScreenBoundary";
import { PlannerFrame } from "@/components/planner/PlannerFrame";
import { decideSwipe, swipeDestination, swipeStartAllowed } from "@/lib/shell/tab-swipe";
import { PlannerBridge, parseView, parseWalksTab, type AppView } from "@/lib/shell/planner-bridge";
import type { AttractionCategory } from "@/lib/types";

interface AppShellProps {
  greetingName: string | null;
  suggestedPace: number | null;
  suggestedCategories: AttractionCategory[] | null;
}

/**
 * The app's one page. The planner stays mounted for as long as the page lives (its GPS watch, chat and
 * timers keep running); screens are switched with `?view=` and the History API, so Back works and nothing
 * unmounts. Home, Social and Me are drawn over it; Walks is the planner's own side panel shown
 * full-size; Plan and Live walk are the planner as it was. The five-destination bar is on every screen.
 */
function Shell({ greetingName, suggestedPace, suggestedCategories }: AppShellProps) {
  const params = useSearchParams();
  const view = parseView(params.get("view"));
  const walksTab = parseWalksTab(params.get("tab"));
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const profileParam = params.get("u");
  const profileId = profileParam && uuid.test(profileParam) ? profileParam : null;
  const tokenParam = params.get("w");
  const nearbyToken = tokenParam && uuid.test(tokenParam) ? tokenParam : null;
  const addParam = params.get("add");
  const addCode = addParam && /^[A-Z0-9]{6,12}$/.test(addParam) ? addParam : null;
  const [bridge] = useState(() => new PlannerBridge());
  const live = useSyncExternalStore(bridge.subscribe, bridge.getState, bridge.getState);
  const lang = shellLang(live.settings);

  const navigate = useCallback((next: AppView) => {
    window.history.pushState(null, "", next === "home" ? "/app" : `/app?view=${next}`);
  }, []);

  // A walk starting takes the screen to the live walk; one ending leaves it (the finish card is on Plan).
  const wasLive = useRef(false);
  useEffect(() => {
    if (live.walkLive && !wasLive.current && view !== "walk") {
      window.history.replaceState(null, "", "/app?view=walk");
    } else if (!live.walkLive && wasLive.current && view === "walk") {
      window.history.replaceState(null, "", "/app?view=plan");
    }
    wasLive.current = live.walkLive;
  }, [live.walkLive, view]);

  // A reload (or a deep link) on the live-walk screen with no walk running has nothing to show and no way out
  // (no tab bar, no Back). Go Home, where "Continue walk" is offered. Wait for the planner's first publish
  // (it sets `settings`) so this cannot race a walk that is just starting.
  const walkSeen = useRef(false);
  useEffect(() => {
    if (live.walkLive) walkSeen.current = true;
    if (view === "walk" && !live.walkLive && !walkSeen.current && bridge.actions && live.settings) {
      window.history.replaceState(null, "", "/app");
    }
  }, [view, live.walkLive, live.settings, bridge]);

  // Swipe between the five tabs (phone only: where the bottom bar shows). Finger left = next, right = previous.
  const [swipeFrom, setSwipeFrom] = useState<"start" | "end" | null>(null);
  const swipeState = useRef({ view, walkLive: live.walkLive, blocked: live.chatFull || live.mapFull });
  swipeState.current = { view, walkLive: live.walkLive, blocked: live.chatFull || live.mapFull };
  useEffect(() => {
    let start: { x: number; y: number; t: number } | null = null;
    const phone = () => window.matchMedia("(max-width: 1023px)").matches;
    const onStart = (e: TouchEvent) => {
      const st = swipeState.current;
      start = null;
      if (e.touches.length !== 1 || !phone() || st.blocked || st.view === "walk") return;
      if (document.querySelector("[role=dialog]")) return;
      if (!swipeStartAllowed(e.target instanceof Element ? e.target : null)) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    };
    const onEnd = (e: TouchEvent) => {
      const s0 = start;
      start = null;
      if (!s0 || e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s0.x;
      const dir = decideSwipe({ dx, dy: t.clientY - s0.y, ms: Date.now() - s0.t, touches: 1 });
      const st = swipeState.current;
      const to = swipeDestination(st.view, dir, st.walkLive);
      if (!to) return;
      setSwipeFrom(dx < 0 ? "end" : "start");
      navigate(navTarget(to === "social" ? "walks" : to, st.walkLive));
    };
    const cancel = () => {
      start = null;
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", cancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", cancel);
    };
  }, [navigate]);
  useEffect(() => {
    if (!swipeFrom) return;
    const id = window.setTimeout(() => setSwipeFrom(null), 220);
    return () => window.clearTimeout(id);
  }, [swipeFrom]);

  const plannerShown = view === "plan" || view === "walk" || view === "walks";

  return (
    <div data-view={view} data-swipe={swipeFrom ?? undefined} className="font-app-sans text-charcoal">
      {/* Outermost net only: if the planner itself throws it unmounts (the walk is saved and offered again on Home). */}
      <ScreenBoundary name="planner" lang={lang} onBack={view === "home" ? undefined : () => navigate("home")}>
        <PlannerFrame
          suggestedPace={suggestedPace}
          suggestedCategories={suggestedCategories}
          view={view}
          walksTab={walksTab}
          bridge={bridge}
          onNavigate={navigate}
          active={plannerShown}
          bottomBar={!live.mapFull}
        />
      </ScreenBoundary>
      {view === "home" ? (
        <ScreenBoundary name="home" lang={lang} walkLive={live.walkLive}>
          <HomeView greetingName={greetingName} lang={lang} bridge={bridge} walkLive={live.walkLive} signedIn={live.signedIn} requests={live.walkRequests} onNavigate={navigate} />
        </ScreenBoundary>
      ) : null}
      {view === "social" ? (
        <ScreenBoundary name="social" lang={lang} walkLive={live.walkLive} onBack={() => navigate(live.walkLive ? "walk" : "home")}>
          <SocialView lang={lang === "he" ? "he" : "en"} bridge={bridge} signedIn={live.signedIn} profileId={profileId} nearbyToken={nearbyToken} addCode={addCode} requests={live.walkRequests} requestsAvailable={live.requestsAvailable} walkLive={live.walkLive} />
        </ScreenBoundary>
      ) : null}
      {view === "me" ? (
        <ScreenBoundary name="me" lang={lang} walkLive={live.walkLive} onBack={() => navigate(live.walkLive ? "walk" : "home")}>
          <MeView lang={lang} settings={live.settings} bridge={bridge} signedIn={live.signedIn} walkLive={live.walkLive} suggestedPace={suggestedPace} />
        </ScreenBoundary>
      ) : null}

      {live.walkLive && view !== "walk" && view !== "home" && view !== "plan" && !live.chatFull && !live.mapFull ? <WalkingBar lang={lang} onBack={() => navigate("walk")} /> : null}
      {live.chatFull || live.mapFull ? null : <TabBar view={view} lang={lang} friendBadge={live.friendRequests} walkLive={live.walkLive} onNavigate={navigate} />}
      <Rail view={view} lang={lang} friendBadge={live.friendRequests} walkLive={live.walkLive} onNavigate={navigate} />
    </div>
  );
}

export function AppShell(props: AppShellProps) {
  // useSearchParams needs a Suspense boundary for prerendering in this Next version.
  return (
    <>
      {/* Outside the Suspense boundary so the server renders it: the opening is there from the first byte. */}
      <Splash />
      <Suspense fallback={null}>
        <Shell {...props} />
      </Suspense>
    </>
  );
}
