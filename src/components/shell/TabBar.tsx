"use client";

import { HomeIcon, PersonIcon, PlanIcon, WalkIcon, WalksIcon } from "@/components/shell/icons";
import { R58_PATHS } from "@/components/ui/r58-icons";
import { NAV_ITEMS, navFor, navTarget } from "@/components/shell/nav";
import type { AppView } from "@/lib/shell/planner-bridge";

/** A walk is running: a small leather dot on the Walk tab ("you / now"), cut out of the bar colour so it reads on the pine tab too. */
export function LiveDot({ className = "" }: { className?: string }) {
  return <span aria-hidden data-testid="walk-live-dot" className={`pointer-events-none absolute h-2.5 w-2.5 rounded-full bg-[var(--tk-leather)] shadow-[0_0_0_2px_var(--tk-nav-fill,var(--tk-cream))] ${className}`} />;
}

export const NAV_ICONS = { home: HomeIcon, plan: PlanIcon, walk: WalkIcon, walks: WalksIcon, me: PersonIcon } as const;

/** Round 33 tab-bar glyphs (24px, stroke 1.6, drawn by the stylesheet). The desktop rail keeps NAV_ICONS. */
const BAR_PATHS = {
  home: <path d={R58_PATHS.home} />,
  plan: <path d={R58_PATHS.spark} />,
  walk: <path d={R58_PATHS.walk} />,
  walks: <path d={R58_PATHS.map} />,
  me: <path d={R58_PATHS.user} />,
} as const;

/** Phone bottom bar: Home, Plan, Walk, Walks, Me. Light bar, a hairline on top; the current tab has a wash pill behind an accent icon. */
export function TabBar({
  view,
  lang,
  friendBadge,
  walkLive = false,
  onNavigate,
  deskOnly = false,
}: {
  deskOnly?: boolean;
  view: AppView;
  lang: "he" | "en";
  friendBadge: number;
  walkLive?: boolean;
  onNavigate: (view: AppView) => void;
}) {
  const current = navFor(view);
  return (
    <nav aria-label="App" className={`r33-tabs${deskOnly ? " r58-hide-lg" : ""}`}>
      {NAV_ITEMS.map((i) => {
        const on = current === i.id;
        return (
          <button key={i.id} type="button" onClick={() => onNavigate(navTarget(i.id, walkLive))} aria-current={on ? "page" : undefined} className="r33-tab">
            <i>
              <svg viewBox="0 0 24 24" aria-hidden>{BAR_PATHS[i.id]}</svg>
            </i>
            {i[lang]}
            {i.id === "walk" && walkLive ? <LiveDot className="end-[28%] top-1" /> : null}
            {i.id === "walks" && friendBadge > 0 ? (
              <span className="absolute end-[20%] top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-terra px-1 text-[15px] font-semibold leading-none text-on-accent">
                {friendBadge}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
