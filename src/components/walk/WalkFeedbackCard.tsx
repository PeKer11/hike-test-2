"use client";

import { useState } from "react";

import { Button, Card } from "@/components/ui";
import { CheckIcon, CloseIcon, StarIcon, ThumbDownIcon, ThumbUpIcon } from "@/components/ui/icons";
import { CATEGORY_EMOJI } from "@/lib/constants/categories";
import { googlePlaceId } from "@/lib/preferences/memory-proposal";
import { socialEnabled } from "@/lib/social/flag";
import type { Attraction } from "@/lib/types";
import { stopFeedbackOffConfirm } from "@/lib/types/walk-settings";

const COPY = {
  en: {
    title: "How were the stops?",
    dismiss: "Dismiss feedback",
    liked: "Liked",
    disliked: "Did not like",
    likedSep: " ",
    recommend: "Recommend",
    review: "Short review of",
    optional: "(optional)",
    publicNote: "Shown publicly to other Traike users as \u201ca Traike user\u201d, with no name.",
    more: "Anything else about this walk? (optional)",
    placeholder: "I loved the nature stops, less into the shopping streets",
    send: "Send",
    saving: "Saving…",
    done: "Done",
    skip: "Skip",
    close: "Close",
    thanksSaved: "Thanks — that shapes your next walk.",
    thanks: "Thanks!",
    needLearning: "For your ratings to improve your routes, turn on 'Remember my preferences'.",
    enable: "Turn on",
    stopAsking: "Don't ask again",
    rememberPlaces: "Remember that you were at these places?",
    yes: "Yes",
    no: "No",
    placesSaved: "Saved: later walks will not suggest them unless you ask.",
    placesNotSaved: "Not saved.",
    placesPartly: "Only some of the places were saved.",
  },
  he: {
    title: "איך היו העצירות?",
    dismiss: "סגירת המשוב",
    liked: "אהבתי",
    disliked: "לא אהבתי",
    likedSep: ": ",
    recommend: "המלצה",
    review: "ביקורת קצרה על",
    optional: "(לא חובה)",
    publicNote: "יוצג לשאר משתמשי Traike בלי שם.",
    more: "עוד משהו על ההליכה? (לא חובה)",
    placeholder: "אהבתי את עצירות הטבע, פחות את רחובות הקניות",
    send: "שליחה",
    saving: "שומר…",
    done: "סיום",
    skip: "דילוג",
    close: "סגירה",
    thanksSaved: "תודה, זה ישפיע על המסלולים הבאים.",
    thanks: "תודה!",
    needLearning: "כדי שהדירוג ישפר את המסלולים, צריך להפעיל 'לזכור את ההעדפות שלי'",
    enable: "להפעיל",
    stopAsking: "לא לשאול שוב",
    rememberPlaces: "לזכור שהייתי במקומות האלה?",
    yes: "כן",
    no: "לא",
    placesSaved: "נשמר: לא אציע אותם שוב אלא אם תבקשו.",
    placesNotSaved: "לא נשמר.",
    placesPartly: "נשמרו רק חלק מהמקומות.",
  },
} as const;

interface WalkFeedbackCardProps {
  /** The stops the finished walk was made of — one rating row per stop. */
  attractions: Attraction[];
  /** The stops the walker got to; only those are offered to memory. Absent: all of them were. */
  visitedIds?: string[];
  /** Mirrors the "Remember my preferences" setting; the server re-checks it. */
  learnPreferences: boolean;
  onDismiss: () => void;
  lang?: "he" | "en";
  /** The walker turned learning on from the card: an explicit yes. */
  onEnableLearning?: () => void;
  /** The walker confirmed "don't ask again". */
  onStopAsking?: () => void;
}

/**
 * Post-walk question, asked per stop rather than about the walk as a whole: a
 * walk with a museum and a park used to send both the same signal even when the
 * walker only cared about one of them.
 *
 * Every tap is sent on its own, so a walker who rates two stops and pockets the
 * phone keeps those two. Deliberately dismissable at any point — it appears
 * while the walker is putting their phone away, so it can never block anything
 * or demand an answer for every stop.
 */
export function WalkFeedbackCard({
  attractions,
  visitedIds,
  learnPreferences,
  onDismiss,
  lang = "en",
  onEnableLearning,
  onStopAsking,
}: WalkFeedbackCardProps) {
  const t = COPY[lang];
  const dir = lang === "he" ? "rtl" : "ltr";
  // "Shapes your next walk" is only said once the server answered that it saved something.
  const [saved, setSaved] = useState(false);
  const [recommended, setRecommended] = useState<Record<string, boolean>>({});
  const [reviews, setReviews] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<Record<string, boolean>>({});
  const [comment, setComment] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDone, setIsDone] = useState(false);
  // "Remember I was at these places?" (R6-4): one tap per walk, never automatic.
  const [placesMemory, setPlacesMemory] = useState<"ask" | "saving" | "saved" | "partial" | "failed" | "declined" | "consent">("ask");
  const walked = visitedIds ? attractions.filter((a) => visitedIds.includes(a.id)) : attractions;
  const rememberPlaces = async () => {
    setPlacesMemory("saving");
    const places = walked.map((a) => {
      const google = googlePlaceId(a);
      return google
        ? { source: "google", placeRef: google }
        : { source: "osm", placeRef: `${a.coordinates.lat.toFixed(4)},${a.coordinates.lng.toFixed(4)}`, label: a.name };
    });
    try {
      const res = await fetch("/api/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "walked_batch", origin: "walk_end", places }) });
      const skipped = res.ok ? ((await res.json().catch(() => null)) as { skipped?: number } | null)?.skipped : 0;
      setPlacesMemory(res.status === 403 ? "consent" : !res.ok ? "failed" : skipped ? "partial" : "saved");
    } catch {
      setPlacesMemory("failed");
    }
  };

  const send = async (body: Record<string, unknown>, learn = learnPreferences) => {
    try {
      const response = await fetch("/api/walk-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, learnPreferences: learn }),
      });
      if (((await response.json()) as { saved?: boolean }).saved === true) setSaved(true);
    } catch {
      // Nothing to say to the walker: they rated a walk that is already over,
      // and a retry prompt would be more annoying than the lost signal.
    }
  };

  const ratingOf = (attraction: Attraction, liked: boolean) => ({
    id: attraction.id,
    name: attraction.name,
    lat: attraction.coordinates.lat,
    lng: attraction.coordinates.lng,
    category: attraction.category,
    liked,
  });

  const rate = (attraction: Attraction, liked: boolean) => {
    setRatings((current) => ({ ...current, [attraction.id]: liked }));
    void send({ ratings: [ratingOf(attraction, liked)] });
  };

  const enableLearning = async () => {
    onEnableLearning?.();
    const tapped = attractions.filter((a) => ratings[a.id] !== undefined).map((a) => ratingOf(a, ratings[a.id]));
    if (tapped.length === 0) return;
    // Ratings tapped before the yes were not saved. The server must hold the consent before they go again.
    await fetch("/api/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ consent: "granted" }),
    }).catch(() => undefined);
    await send({ ratings: tapped }, true);
  };

  const recommend = (attraction: Attraction, on = !recommended[attraction.id]) => {
    setRecommended((current) => ({ ...current, [attraction.id]: on }));
    if (on) rate(attraction, true); // recommending a place also counts as liking it for this walker
    // Same id the thumbs use; the server accepts only OSM and Google place ids.
    void fetch("/api/places/recommend", {
      method: on ? "PUT" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ poiKey: attraction.id, category: attraction.category, tags: [], lat: attraction.coordinates.lat, lng: attraction.coordinates.lng, name: attraction.name, review: reviews[attraction.id] ?? "" }),
    }).catch(() => {});
  };

  const submitComment = async () => {
    setIsSaving(true);
    await send({ comment: comment.trim() });
    setIsSaving(false);
    setIsDone(true);
  };

  if (isDone) {
    return (
      <div dir={dir}>
        <Card className="r58-livecard space-y-2">
          <p className="text-sm text-charcoal/80">{saved ? t.thanksSaved : t.thanks}</p>
          <Button variant="secondary" fullWidth onClick={onDismiss}>
            {t.close}
          </Button>
        </Card>
      </div>
    );
  }

  const ratedCount = Object.keys(ratings).length;

  return (
    <div dir={dir}>
    <Card className="r58-livecard space-y-3">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-display text-base font-bold text-forest">{t.title}</h2>
        <button
          type="button"
          aria-label={t.dismiss}
          onClick={onDismiss}
          className="flex h-6 w-6 cursor-pointer items-center justify-center text-charcoal/40 transition hover:text-charcoal/70"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      {!learnPreferences && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-terra/10 px-3 py-2">
          <p className="text-[13px] text-charcoal/80">{t.needLearning}</p>
          <button type="button" onClick={() => void enableLearning()} className="min-h-11 shrink-0 cursor-pointer text-[13px] font-semibold text-forest underline">
            {t.enable}
          </button>
        </div>
      )}

      <ul className="divide-y divide-charcoal/10 rounded-lg border border-charcoal/10">
        {attractions.map((attraction) => {
          const rating = ratings[attraction.id];

          return (
            <li
              key={attraction.id}
              className="flex items-center justify-between gap-2 px-3 py-2"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="text-base leading-none">
                  {CATEGORY_EMOJI[attraction.category] ?? "📍"}
                </span>
                <span className="truncate text-sm text-charcoal/80">
                  <bdi>{attraction.name}</bdi>
                </span>
              </div>
              <button
                type="button"
                onClick={() => rate(attraction, true)}
                aria-label={`${t.liked}${t.likedSep}${attraction.name}`}
                aria-pressed={rating === true}
                className={`flex shrink-0 items-center justify-center rounded-full p-1 text-forest transition ${
                  rating === true
                    ? "bg-terra/15 opacity-100"
                    : "opacity-40 hover:opacity-80"
                }`}
              >
                <ThumbUpIcon />
              </button>
              <button
                type="button"
                onClick={() => rate(attraction, false)}
                aria-label={`${t.disliked}${t.likedSep}${attraction.name}`}
                aria-pressed={rating === false}
                className={`flex shrink-0 items-center justify-center rounded-full p-1 text-forest transition ${
                  rating === false
                    ? "bg-charcoal/10 opacity-100"
                    : "opacity-40 hover:opacity-80"
                }`}
              >
                <ThumbDownIcon />
              </button>
              {socialEnabled() && (
                <button
                  type="button"
                  onClick={() => recommend(attraction)}
                  aria-label={`${t.recommend}${t.likedSep}${attraction.name}`}
                  aria-pressed={recommended[attraction.id] === true}
                  className={`flex shrink-0 items-center justify-center rounded-full p-1 text-terra transition ${
                    recommended[attraction.id] ? "bg-terra/15 opacity-100" : "opacity-40 hover:opacity-80"
                  }`}
                >
                  <StarIcon filled={recommended[attraction.id] === true} />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {socialEnabled() &&
        attractions
          .filter((attraction) => recommended[attraction.id])
          .map((attraction) => (
            <div key={attraction.id} className="space-y-1">
              <label className="block text-[13px] font-medium text-charcoal/80">{t.review} <bdi>{attraction.name}</bdi> {t.optional}</label>
              <textarea
                value={reviews[attraction.id] ?? ""}
                onChange={(event) => setReviews((current) => ({ ...current, [attraction.id]: event.target.value.slice(0, 280) }))}
                onBlur={() => recommend(attraction, true)}
                rows={2}
                className="w-full rounded-md border border-charcoal/15 px-3 py-2 text-base sm:text-sm focus:border-terra focus:outline-none"
              />
              <p className="text-[13px] text-charcoal/60">{t.publicNote}</p>
            </div>
          ))}

      <div className="space-y-2">
        <label className="block text-[13px] font-medium text-charcoal/80">
          {t.more}
        </label>
        <textarea
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          rows={2}
          dir="auto"
          placeholder={t.placeholder}
          className="w-full rounded-md border border-charcoal/15 px-3 py-2 text-base sm:text-sm focus:border-terra focus:outline-none"
        />
        <Button
          fullWidth
          disabled={isSaving || !comment.trim()}
          onClick={() => void submitComment()}
        >
          {isSaving ? t.saving : t.send}
        </Button>
      </div>

      {walked.length > 0 && placesMemory !== "declined" && (
        <div data-testid="remember-places" className="space-y-2 rounded-lg bg-forest/5 px-3 py-2">
          {placesMemory === "ask" || placesMemory === "saving" ? (
            <>
              <p className="text-[14px] font-semibold text-charcoal">{t.rememberPlaces}</p>
              <div className="flex gap-2">
                <Button disabled={placesMemory === "saving"} onClick={() => void rememberPlaces()} className="min-h-11 px-5">
                  {t.yes}
                </Button>
                <Button variant="secondary" onClick={() => setPlacesMemory("declined")} className="min-h-11 px-5">
                  {t.no}
                </Button>
              </div>
            </>
          ) : placesMemory === "consent" ? (
            <p className="text-[13px] text-charcoal/70">{t.needLearning}</p>
          ) : (
            <p className="flex items-center gap-1.5 text-[13px] text-charcoal/70">
              {placesMemory === "saved" ? <CheckIcon className="h-4 w-4 shrink-0 text-forest" /> : null}
              {placesMemory === "saved" ? t.placesSaved : placesMemory === "partial" ? t.placesPartly : t.placesNotSaved}
            </p>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={ratedCount > 0 ? () => setIsDone(true) : onDismiss}
        className="w-full cursor-pointer text-center text-[13px] text-charcoal/40 transition hover:text-charcoal/70"
      >
        {ratedCount > 0 ? t.done : t.skip}
      </button>
      {onStopAsking && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm(stopFeedbackOffConfirm(lang === "he"))) onStopAsking();
          }}
          className="w-full cursor-pointer text-center text-[13px] text-charcoal/60 underline transition hover:text-charcoal"
        >
          {t.stopAsking}
        </button>
      )}
    </Card>
    </div>
  );
}
