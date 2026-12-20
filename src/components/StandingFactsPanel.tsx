"use client";

import { useEffect, useState } from "react";

import { useFocusMemory } from "@/components/assistant/useFocusMemory";
import { CloseIcon } from "@/components/ui/icons";
import { focusNames } from "@/lib/assistant/focus";
import type { StoredFact } from "@/lib/preferences/fact-extractor";
import { resolvePlaces } from "@/lib/walks/friend-plan";

/**
 * "Things I remember about you" — the standing facts the app has picked up from
 * what the walker typed, each with when it was last heard and a way to delete
 * it.
 *
 * Not optional dressing. These facts go in front of the model on every walk the
 * walker asks for, and a memory that silently changes results but cannot be
 * inspected or removed is the worst version of this feature. It ships alongside
 * the injection, not after it.
 */

/** Names per opening of the list: one lookup request. */
const NAMES_PER_OPENING = 10;
/** Names looked up while the page lives, by place id (null: asked, none found). Memory only: never written anywhere. */
const googleNameCache = new Map<string, string | null>();
const cachedNames = (): Record<string, string> => Object.fromEntries([...googleNameCache].filter((e): e is [string, string] => e[1] !== null));

interface WalkedRow {
  id: string;
  label: string | null;
  source: string;
  /** Google rows only: the place id, to look the name up for display. */
  placeRef?: string;
  walkedOn: string | null;
  createdAt: string;
}

interface StandingFactsPanelProps {
  /** Open from the start (the Profile page for this list). */
  defaultOpen?: boolean;
  /** Whether there is an account to read facts from. */
  isSignedIn?: boolean;
  /**
   * Mirrors the "Remember my preferences" setting — the same gate the writes
   * are behind. With learning off nothing new is recorded, but what is already
   * stored still shows, because that is exactly when a walker wants to look.
   */
  learnPreferences?: boolean;
  /** Shown when nothing is stored yet; without it the panel renders nothing. */
  emptyText?: string;
  lang?: "he" | "en";
}

/** How long ago a fact was last heard, in words rather than a timestamp. */
function lastHeard(timestamp: number, now: number, lang: "he" | "en" = "en"): string {
  const days = Math.floor((now - timestamp) / (24 * 60 * 60 * 1000));

  if (lang === "he") {
    if (days <= 0) return "נשמע היום";
    if (days === 1) return "נשמע אתמול";
    if (days < 30) return `נשמע לפני ${days} ימים`;
    const m = Math.floor(days / 30);
    return m === 1 ? "נשמע לפני חודש" : `נשמע לפני ${m} חודשים`;
  }

  if (days <= 0) return "heard today";
  if (days === 1) return "heard yesterday";
  if (days < 30) return `heard ${days} days ago`;

  const months = Math.floor(days / 30);
  return months === 1 ? "heard a month ago" : `heard ${months} months ago`;
}

export function StandingFactsPanel({
  isSignedIn = false,
  learnPreferences = false,
  lang = "en",
  defaultOpen = false,
  emptyText,
}: StandingFactsPanelProps) {
  const he = lang === "he";
  const [facts, setFacts] = useState<StoredFact[]>([]);
  const [isOpen, setIsOpen] = useState(defaultOpen);
  // Read once, when the facts land, rather than on every render: "heard 3 days
  // ago" must not change under the walker because something else re-rendered.
  const [loadedAt, setLoadedAt] = useState(0);

  // Places the walker said they already walked (R6-4): read beside the facts, deleted one by one.
  const [walked, setWalked] = useState<WalkedRow[]>([]);
  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/memory");
        if (!res.ok) return;
        const data = (await res.json()) as { walked?: unknown };
        if (!cancelled && Array.isArray(data?.walked)) setWalked(data.walked as WalkedRow[]);
      } catch {
        // nothing stored, or the table is not there yet
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  useEffect(() => {
    if (!isSignedIn) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch("/api/standing-facts");
        if (!res.ok) return;

        const rows = (await res.json()) as StoredFact[];
        if (cancelled || !Array.isArray(rows)) return;

        setFacts(rows);
        setLoadedAt(Date.now());
      } catch {
        // Offline, or nothing stored — an empty list is the honest answer.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  // The attraction types the walker tapped in the planner chat.
  const focus = useFocusMemory(isSignedIn);
  const focusTypes = focus.memory?.types ?? [];
  const forgetFocus = async () => {
    setForgetError(null);
    if (!(await focus.save({ types: [] }))) setForgetError(he ? "לא הצלחנו לשכוח את זה. נסו שוב." : "Couldn't forget that one. Try again.");
  };

  // A delete the account refused. Named so the walker can see which one.
  const [forgetError, setForgetError] = useState<string | null>(null);

  /**
   * Dropped locally first and then on the account. The walker asked for the
   * fact gone; leaving it on screen while a request is in flight reads as
   * hesitation about whether they meant it.
   *
   * But a delete that fails has to come back. This is not a best-effort mirror
   * of something already true locally — the fact still exists, and it still
   * goes in front of the model on every walk the walker builds from here. A
   * row quietly surviving a ✕ the walker watched land is the same class of bug
   * as Undo silently doing nothing, and it lasts longer.
   */
  const forget = (factId: string) => {
    const removed = facts.find((fact) => fact.id === factId);
    setFacts((current) => current.filter((fact) => fact.id !== factId));
    setForgetError(null);

    void (async () => {
      try {
        const res = await fetch(
          `/api/standing-facts?id=${encodeURIComponent(factId)}`,
          { method: "DELETE" },
        );
        if (res.ok) {
          return;
        }
      } catch {
        // Offline, or the route is not there. Same outcome as a refused
        // delete: the fact is still on the account.
      }

      if (removed) {
        // Back where it was — the list is newest-heard first, the same order
        // the route hands it over in.
        setFacts((current) =>
          [...current, removed].sort((a, b) => b.lastSeenAt - a.lastSeenAt),
        );
      }
      setForgetError(
        removed
          ? he
            ? `לא הצלחנו לשכוח את "${removed.text}" — זה עדיין בחשבון שלך. נסו שוב.`
            : `Couldn't forget "${removed.text}" — it's still on your account. Try again.`
          : he
            ? "לא הצלחנו לשכוח את זה. נסו שוב."
            : "Couldn't forget that one. Try again.",
      );
    })();
  };

  // A Google row is stored without a name (Google's terms): the name is looked up when the list is opened, kept only on
  // this screen. Opened, not mounted: each lookup counts against the Places quota.
  const [googleNames, setGoogleNames] = useState<Record<string, string>>(cachedNames);
  useEffect(() => {
    if (!isOpen) return;
    setGoogleNames(cachedNames());
    const ids = walked.flatMap((p) => (p.source === "google" && p.placeRef && !googleNameCache.has(p.placeRef) ? [p.placeRef] : [])).slice(0, NAMES_PER_OPENING);
    if (ids.length === 0) return;
    let cancelled = false;
    void resolvePlaces(ids, fetch, "memory").then((found) => {
      // Nothing at all came back: a failed request, asked again next time.
      if (found.size > 0) ids.forEach((id) => googleNameCache.set(id, found.get(id)?.name ?? null));
      if (!cancelled) setGoogleNames(cachedNames());
    });
    return () => {
      cancelled = true;
    };
    // Once per opening: a row deleted while open needs no new lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, walked.length > 0]);
  const placeName = (p: WalkedRow) => p.label ?? (p.placeRef ? googleNames[p.placeRef] : undefined) ?? (he ? "מקום ממפות Google" : "A Google Maps place");
  const forgetPlace = (place: WalkedRow) => {
    setWalked((current) => current.filter((p) => p.id !== place.id));
    setForgetError(null);
    void (async () => {
      try {
        const res = await fetch(`/api/memory?kind=walked&id=${encodeURIComponent(place.id)}`, { method: "DELETE" });
        if (res.ok) return;
      } catch {
        // still on the account
      }
      setWalked((current) => [place, ...current]);
      setForgetError(he ? `לא הצלחנו למחוק את "${placeName(place)}". נסו שוב.` : `Couldn't delete "${placeName(place)}". Try again.`);
    })();
  };
  const [confirmAll, setConfirmAll] = useState(false);
  const forgetAll = () => {
    if (!confirmAll) {
      setConfirmAll(true);
      return;
    }
    setConfirmAll(false);
    void (async () => {
      try {
        const res = await fetch("/api/memory?all=1", { method: "DELETE" });
        if (res.ok && (!focusTypes.length || (await focus.save({ types: [] })))) {
          setFacts([]);
          setWalked([]);
          return;
        }
      } catch {
        // nothing was deleted
      }
      setForgetError(he ? "לא הצלחנו למחוק הכול. נסו שוב." : "Couldn't delete everything. Try again.");
    })();
  };

  if (!isSignedIn || (facts.length === 0 && walked.length === 0 && focusTypes.length === 0)) {
    // A sheet that opens on nothing shrinks to its title: the caller can give it one quiet line instead.
    return isSignedIn && emptyText ? <p className="r58-quiet r58-prefnote" role="status">{emptyText}</p> : null;
  }

  return (
    <section className="bg-cream font-app-sans">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="tk-bar w-full cursor-pointer"
      >
        <span>{he ? "מה שאני זוכר עליכם" : "Things I remember about you"} (<bdi>{facts.length + walked.length + (focusTypes.length ? 1 : 0)}</bdi>)</span>
        <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
      </button>

      {isOpen && (
        <div className="space-y-2 px-4 py-3">
          {focusTypes.length ? (
            <div data-testid="remembered-focus" className="flex items-center justify-between gap-2 rounded-md bg-paper/70 px-2 py-1.5 text-[13px]">
              <span className="text-charcoal/80">
                {he ? "סוגי האטרקציות שלי" : "My attraction types"}: {focusNames(focusTypes, he)}
              </span>
              <button type="button" onClick={() => void forgetFocus()} className="min-h-9 shrink-0 cursor-pointer rounded-full px-2 text-[13px] font-semibold text-terra hover:bg-terra/10">
                {he ? "מחיקה" : "Delete"}
              </button>
            </div>
          ) : null}
          <ul aria-label={he ? "מה שאני זוכר עליכם" : "Things I remember about you"} className="space-y-1">
            {facts.map((fact) => (
              <li
                key={fact.id}
                className="flex items-center justify-between gap-2 rounded-md bg-paper/70 px-2 py-1.5 text-[13px]"
              >
                <span className="text-charcoal/80">
                  {fact.text}
                  <span className="ms-2 text-charcoal/40">
                    {lastHeard(fact.lastSeenAt, loadedAt, lang)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => forget(fact.id)}
                  aria-label={he ? `לשכוח את "${fact.text}"` : `Forget "${fact.text}"`}
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center text-charcoal/40 hover:text-terra"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          {walked.length > 0 && (
            <>
              <p className="pt-1 text-[13px] font-semibold text-charcoal/70">{he ? "מקומות שכבר הלכת בהם" : "Places you already walked"}</p>
              <ul aria-label={he ? "מקומות שכבר הלכת בהם" : "Places you already walked"} className="space-y-1">
                {walked.map((place) => (
                  <li key={place.id} dir="auto" className="flex items-center justify-between gap-2 rounded-md bg-paper/70 px-2 py-1.5 text-[13px]">
                    <span className="text-charcoal/80">
                      <bdi>{placeName(place)}</bdi>
                      {(place.walkedOn ?? place.createdAt) && (
                        <span className="ms-2 text-charcoal/40">
                          <bdi dir="ltr">{new Date(place.walkedOn ?? place.createdAt).toLocaleDateString(he ? "he-IL" : "en-GB")}</bdi>
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => forgetPlace(place)}
                      aria-label={`${he ? "מחיקה" : "Delete"}: ${placeName(place)}`}
                      className="min-h-9 shrink-0 cursor-pointer rounded-full px-2 text-[13px] font-semibold text-terra hover:bg-terra/10"
                    >
                      {he ? "מחיקה" : "Delete"}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {walked.some((p) => p.placeRef && googleNames[p.placeRef]) ? <p className="text-[12px] text-charcoal/60">{he ? "נתונים: Google Maps" : "Data: Google Maps"}</p> : null}
          <button type="button" onClick={forgetAll} className="min-h-9 cursor-pointer rounded-full px-2 text-[13px] font-semibold text-terra hover:bg-terra/10">
            {confirmAll ? (he ? "למחוק את כל מה שזכרתי?" : "Delete everything I remember?") : he ? "מחיקת הכול" : "Delete all"}
          </button>
          {forgetError && (
            <p
              role="alert"
              className="rounded-md bg-rose-50 px-2 py-1.5 text-[13px] text-rose-700"
            >
              {forgetError}
            </p>
          )}
          <p className="text-[13px] text-charcoal/60">
            {learnPreferences
              ? he
                ? "אלה משפיעים על האופן שבו אנחנו מבינים את הבקשות שלכם. מחקו כל דבר שאינו נכון."
                : "These shape how we read what you ask for. Delete anything that isn't true."
              : he
                ? "למידת ההעדפות כבויה, ולכן לא נוסף דבר חדש — אבל אלה עדיין בשימוש."
                : "Preference learning is off, so nothing new is being added — but these are still used."}
          </p>
        </div>
      )}
    </section>
  );
}
