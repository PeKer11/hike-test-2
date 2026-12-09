"use client";

import { Card } from "@/components/ui";
import { ClockIcon, CloseIcon, FlagIcon, TrailIcon, WalkIcon } from "@/components/ui/icons";
import type { ReactNode } from "react";
import { finishLabel, stopTypeLine } from "@/lib/places/google-kind";
import type { WalkPlan } from "@/lib/types";
import { formatDistance } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";
import { CATEGORY_EMOJI } from "@/lib/constants/categories";
import { CommunityBadge } from "@/components/walk/CommunityBadge";
import type { CommunityAggregates, SocialLang } from "@/lib/social/aggregates";
import { comfortCopy } from "@/lib/walk/comfort-copy";

interface WalkPlanResultsProps {
  plan: WalkPlan | null;
  error: string | null;
  /** Social layer (NEXT_PUBLIC_SOCIAL=1 + opt-in); absent => nothing extra renders. */
  community?: CommunityAggregates;
  lang?: SocialLang;
  /** Set when the route was swapped for one that skips back-alleys; the button puts the original back. */
  comfort?: { alleys: number; extraMin: number; onRestore: () => void } | null;
  /** Development only: how much of the route runs on back-ways. */
  comfortDebug?: string | null;
  /** The Plan screen's list (round 14): a title bar with the versions control, then one row per stop with a remove button. The totals are in the header. */
  list?: { onRemove?: (stopId: string) => void; versions?: ReactNode };
  /** The stop the walker tapped (its place is shown on the map) and the tap handler; absent: the rows are plain. */
  pickedId?: string | null;
  onPick?: (stopId: string) => void;
}

const COPY = {
  en: {
    title: "Your Walk Plan",
    total: (n: number) => `${n} min total`,
    walking: (n: number) => `${n} min walking`,
    visit: (n: number) => `${n} min visit`,
    walk: (n: number) => `${n} min walk`,
    walkingTime: "Walking time",
    visitTime: "Visit time",
    totalLabel: "Total",
    min: (n: number) => `${n} min`,
    dropped: "Didn't fit in time budget:",
    none: "No attractions found in this area for your time budget. Try increasing the search radius or available time.",
    route: "Route",
    remove: "Remove stop",
  },
  he: {
    title: "המסלול שלך",
    total: (n: number) => `${n} דק׳ בסך הכול`,
    walking: (n: number) => `${n} דק׳ הליכה`,
    visit: (n: number) => `${n} דק׳ ביקור`,
    walk: (n: number) => `${n} דק׳ הליכה`,
    walkingTime: "זמן הליכה",
    visitTime: "זמן ביקורים",
    totalLabel: "סה״כ",
    min: (n: number) => `${n} דק׳`,
    dropped: "לא נכנסו בזמן:",
    none: "לא מצאנו מקומות שמתאימים לזמן שלך.",
    route: "המסלול",
    remove: "הסרת תחנה",
  },
} as const;

export function WalkPlanResults({ plan, error, community, lang = "en", comfort, comfortDebug, list, pickedId, onPick }: WalkPlanResultsProps) {
  const t = COPY[lang];
  const units = useUnits();
  if (error) {
    return (
      <Card>
        <p className="text-sm text-rose-700">{error}</p>
      </Card>
    );
  }

  if (!plan) return null;

  // Deliberately not gated on `plan.feasible`: a pinned stop can push a perfectly
  // real itinerary over the time budget, and hiding the whole plan behind "no
  // attractions found" would be both wrong and contradicted by the pin prompt.
  if (plan.orderedAttractions.length === 0) {
    return (
      <Card>
        <p className="text-sm text-charcoal/70">{t.none}</p>
      </Card>
    );
  }

  const walkingMinutes = plan.segments.reduce(
    (sum, s) => sum + s.walkingMinutes,
    0,
  );
  const visitMinutes = plan.orderedAttractions.reduce(
    (sum, a) => sum + a.avgVisitMinutes,
    0,
  );

  if (list) {
    return (
      <section aria-label={t.route} data-testid="plan-stops" className="tk-stops font-app-sans">
        <h2 className="sr-only">{t.route}</h2>
        {list.versions ? <div className="tk-bar tk-versions">{list.versions}</div> : null}
        {comfort ? (
          <div data-testid="comfort-line" className="tk-note">
            <span>{comfortCopy[lang].skipped(comfort.alleys, comfort.extraMin)}</span>
            <button type="button" onClick={comfort.onRestore} className="tk-btn tk-btn-secondary tk-btn-sm !w-auto shrink-0">
              {comfortCopy[lang].restore}
            </button>
          </div>
        ) : null}
        <ol className="tk-stops-card">
          {plan.orderedAttractions.map((attraction, index) => {
            const destination = attraction.tags?.destination === "1" && index === plan.orderedAttractions.length - 1;
            const picked = pickedId === attraction.id;
            const label = destination ? finishLabel(attraction.name, lang) : attraction.name;
            const body = (
              <>
                <span className="ring">{destination ? <FlagIcon className="h-4 w-4" /> : index + 1}</span>
                <span className="name">
                  {label}
                  {community ? <CommunityBadge poiKey={attraction.id} data={community} lang={lang} /> : null}
                </span>
                <span className="tag">{destination ? "" : t.min(attraction.avgVisitMinutes)}</span>
              </>
            );
            return (
              <li key={attraction.id} className={`tk-stop tk-arrive${list.onRemove ? "" : " no-act"}${picked ? " is-picked" : ""}`} style={{ "--n": index } as React.CSSProperties}>
                {onPick ? (
                  <button type="button" aria-pressed={picked} onClick={() => onPick(attraction.id)} className="tk-stop-main">
                    {body}
                  </button>
                ) : (
                  <div className="tk-stop-main">{body}</div>
                )}
                {list.onRemove ? (
                  <button type="button" aria-label={`${t.remove}: ${attraction.name}`} onClick={() => list.onRemove?.(attraction.id)} className="tk-iconbtn">
                    <CloseIcon className="h-5 w-5" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
        {plan.droppedAttractions.length > 0 ? (
          <p className="tk-note">
            <span>
              {t.dropped} {plan.droppedAttractions.map((a) => a.name).join(", ")}
            </span>
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-display text-base font-bold text-forest">{t.title}</h2>
        <div className="mt-1 flex gap-3 text-xs text-charcoal/60">
          <span className="inline-flex items-center gap-1"><ClockIcon className="h-4 w-4" /> {t.total(Math.round(plan.totalMinutes))}</span>
          <span className="inline-flex items-center gap-1"><WalkIcon className="h-4 w-4" /> {t.walking(Math.round(walkingMinutes))}</span>
          <span className="inline-flex items-center gap-1"><TrailIcon className="h-4 w-4" /> {formatDistance(plan.totalDistanceMeters, lang, units)}</span>
        </div>
      </div>

      {comfort ? (
        <div data-testid="comfort-line" className="flex items-center justify-between gap-2 text-xs text-charcoal/70">
          <span>{comfortCopy[lang].skipped(comfort.alleys, comfort.extraMin)}</span>
          <button type="button" onClick={comfort.onRestore} className="min-h-9 shrink-0 font-semibold text-terra underline">
            {comfortCopy[lang].restore}
          </button>
        </div>
      ) : null}
      {process.env.NODE_ENV !== "production" && comfortDebug ? (
        <p data-testid="comfort-debug" className="text-[10px] text-charcoal/40">{comfortDebug}</p>
      ) : null}

      {/* Ordered stops */}
      <ol className="space-y-2">
        {plan.orderedAttractions.map((attraction, index) => {
          const segment = plan.segments[index];
          const emoji = CATEGORY_EMOJI[attraction.category] ?? "📍";
          // The walk's destination is arrived at, not visited: a flag instead of a number, no visit time.
          const destination = attraction.tags?.destination === "1" && index === plan.orderedAttractions.length - 1;
          const typeLine = stopTypeLine({ category: attraction.category, googleType: attraction.tags?.googleType, asked: attraction.tags?.asked === "1" }, lang);

          return (
            <li key={attraction.id} className={`flex gap-2${pickedId === attraction.id ? " rounded-md bg-[var(--tk-stub)]" : ""}`}>
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-terra/15 text-xs font-bold text-terra">
                {destination ? <FlagIcon className="h-3 w-3" /> : index + 1}
              </span>
              <div
                className="flex-1"
                {...(onPick
                  ? {
                      role: "button",
                      tabIndex: 0,
                      "aria-pressed": pickedId === attraction.id,
                      onClick: () => onPick(attraction.id),
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onPick(attraction.id);
                        }
                      },
                    }
                  : {})}
              >
                <p className="text-sm font-medium text-forest">
                  {emoji} {destination ? finishLabel(attraction.name, lang) : attraction.name}
                </p>
                <p className="text-xs text-charcoal/60">
                  {attraction.category === "other" ? `${typeLine} · ` : ""}
                  {destination ? "" : t.visit(attraction.avgVisitMinutes)}
                  {segment
                    ? ` · ${t.walk(Math.round(segment.walkingMinutes))} · ${formatDistance(segment.distanceMeters, lang, units)}`
                    : ""}
                </p>
                {community ? (
                  <CommunityBadge poiKey={attraction.id} data={community} lang={lang} />
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {/* Time breakdown */}
      <div className="rounded-md bg-cream/70 p-2 text-xs text-charcoal/70 space-y-0.5">
        <div className="flex justify-between">
          <span>{t.walkingTime}</span>
          <span>{t.min(Math.round(walkingMinutes))}</span>
        </div>
        <div className="flex justify-between">
          <span>{t.visitTime}</span>
          <span>{t.min(Math.round(visitMinutes))}</span>
        </div>
        <div className="flex justify-between font-semibold text-forest">
          <span>{t.totalLabel}</span>
          <span>{t.min(Math.round(plan.totalMinutes))}</span>
        </div>
      </div>

      {/* Dropped attractions */}
      {plan.droppedAttractions.length > 0 && (
        <div className="text-xs text-charcoal/60">
          <p className="font-medium text-charcoal/80">{t.dropped}</p>
          <p>{plan.droppedAttractions.map((a) => a.name).join(", ")}</p>
        </div>
      )}
    </Card>
  );
}
