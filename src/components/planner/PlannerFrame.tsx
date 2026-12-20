"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import type { AttractionCategory } from "@/lib/types";

import { PlannerBridge, type AppView, type WalksTab } from "@/lib/shell/planner-bridge";

import { WalkPlannerApp } from "./WalkPlannerApp";

/* Iconoir-style glyphs (1.5px stroke, round caps) — DESIGN.md forbids icon
   packages. Deliberately the "fullscreen" corner arrows people already know
   from a video player, not the diagonal arrows the Advanced toggle uses. */
// Same rule as DynamicMap: on the Google map the corner buttons sit bottom-right, above Google's zoom and fullscreen.
const GOOGLE_MAP = process.env.NEXT_PUBLIC_MAP_PROVIDER !== "leaflet" && !!process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;

function IconFullscreen({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth={1.5}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M9 3H3v6M21 9V3h-6M15 21h6v-6M3 15v6h6" />
    </svg>
  );
}

function IconFullscreenExit({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth={1.5}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6" />
    </svg>
  );
}

// A phone has no room for a planner boxed inside a scrolling page, so below
// Tailwind's `sm` it is always the full-viewport version.
const PHONE_QUERY = "(max-width: 639px)";

function subscribePhone(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useIsPhone() {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

interface PlannerFrameProps {
  /**
   * The signed-in walker's saved profile, read on the server by the page above.
   * Nothing here reads them — they are handed straight down to the walk form,
   * which decides what to do with them.
   */
  suggestedPace?: number | null;
  suggestedCategories?: AttractionCategory[] | null;
  /** Inside the app shell: always full-screen, shown only when `active`, and handed the screen to show. */
  view?: AppView;
  walksTab?: WalksTab;
  bridge?: PlannerBridge;
  onNavigate?: (view: AppView) => void;
  /** False on Home and Me: the planner stays mounted (GPS, chat, timers) but out of sight. */
  active?: boolean;
  /** A tab bar sits at the bottom of this screen. */
  bottomBar?: boolean;
}

/**
 * The planner's frame — one mounted `WalkPlannerApp`, two sizes.
 *
 * Like a video embed: the small box and the "fullscreen" box are the same
 * element resized, not two pages. Everything is CSS + one boolean, so no state,
 * GPS watch, timer or in-flight request is lost when the size changes — which is
 * exactly what a route change to a separate /app/plan page used to cost.
 *
 * Deliberately not the browser Fullscreen API: that would hide the site's own
 * chrome (the account indicator / logout), which has to stay reachable.
 */
export function PlannerFrame({
  suggestedPace = null,
  suggestedCategories = null,
  view,
  walksTab,
  bridge,
  onNavigate,
  active = true,
  bottomBar = false,
}: PlannerFrameProps = {}) {
  const [isExpandedChoice, setIsExpanded] = useState(false);
  const isPhone = useIsPhone();
  const inShell = view !== undefined;
  const isExpanded = isExpandedChoice || isPhone || inShell;

  // Esc collapses, the same reflex a real fullscreen player trains.
  useEffect(() => {
    if (!isExpanded || (inShell && !active)) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown);
    // Stop the hub page scrolling behind the expanded planner.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isExpanded, inShell, active]);

  return (
    <div
      className={
        isExpanded
          ? // z-[900] keeps it under the account indicator (z-[1000]) so logout
            // stays clickable while expanded.
            `r58-frame fixed inset-0 z-[900] overflow-hidden bg-cream ${inShell ? "lg:start-[72px]" : ""} ${inShell && !active ? "hidden" : ""} ${bottomBar ? "pb-[calc(62px+env(safe-area-inset-bottom))] lg:pb-0" : ""}`
          : "relative h-[min(72vh,620px)] w-full overflow-hidden rounded-xl border border-charcoal/10 bg-cream shadow-[0_4px_20px_rgba(30,61,47,0.12)]"
      }
    >
      <WalkPlannerApp
        isExpanded={isExpanded}
        onRequestExpand={setIsExpanded}
        suggestedPace={suggestedPace}
        suggestedCategories={suggestedCategories}
        view={view}
        walksTab={walksTab}
        bridge={bridge}
        onNavigate={onNavigate}
      />

      {!isPhone && !inShell && (
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpandedChoice)}
        aria-pressed={isExpanded}
        aria-label={isExpanded ? "Collapse the planner" : "Expand the planner"}
        title={isExpanded ? "Collapse the planner (Esc)" : "Expand the planner"}
        /* Top-right of the map: Leaflet's zoom sits top-left and its attribution
           bottom-right, so this corner is free. While expanded it drops below
           the account indicator, which is pinned to the viewport's top-right.
           z-[600] clears the Leaflet panes. */
        className={`absolute z-[600] inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-forest/20 bg-paper/95 text-forest shadow-[0_4px_20px_rgba(30,61,47,0.12)] transition-colors hover:bg-forest/10 ${
          GOOGLE_MAP && isExpanded ? "right-[7.25rem] top-3.5" : GOOGLE_MAP || !isExpanded ? "right-3 top-3" : "right-3 top-14"
        }`}
      >
        {isExpanded ? (
          <IconFullscreenExit className="h-4 w-4" />
        ) : (
          <IconFullscreen className="h-4 w-4" />
        )}
      </button>
      )}
    </div>
  );
}
