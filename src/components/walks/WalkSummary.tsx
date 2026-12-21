"use client";

import { R58Icon } from "@/components/ui/r58-icons";
import { MiniRoute } from "@/components/walks/MiniRoute";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import { routeOf } from "@/lib/walks/walk-again";
import { displayWalkTitle, titleForWalk } from "@/lib/walks/walk-history";

/** Only split generated titles. A name entered by the walker stays intact. */
export function WalkSummary({ walk, lang, parts, walked }: {
  walk: SavedWalk;
  lang: "he" | "en";
  parts: readonly (string | null)[];
  walked?: string | null;
}) {
  const created = new Date(walk.createdAt);
  const first = walk.stops[0]?.name;
  const count = walk.stops.length;
  const title = displayWalkTitle(walk, lang);
  const automatic = first && Number.isFinite(created.getTime()) && title === titleForWalk(walk.stops, created, lang);
  const stops = lang === "he"
    ? count === 1 ? "תחנה אחת" : `${count} תחנות`
    : count === 1 ? "1 stop" : `${count} stops`;

  return (
    <>
      <span className="r58-minibtn r58-mapmini" aria-hidden>
        <MiniRoute geometry={routeOf(walk)} />
      </span>
      <span className="r58-grow">
        <b className="r58-wtitle"><bdi>{(automatic ? first : title).replace(/\s·\s/g, ", ")}</bdi></b>
        {automatic ? (
          <span className="r58-meta">
            <span>{stops}</span>
            <span><bdi>{created.toLocaleDateString(lang === "he" ? "he-IL" : "en", { month: "short", day: "numeric" })}</bdi></span>
          </span>
        ) : first && first !== title ? (
          <span className="r58-wstop"><R58Icon name="pin" size="sm" /><bdi>{first}</bdi></span>
        ) : null}
        {parts.length > 0 ? <span className="r58-meta r58-facts">{parts.map((part, i) => <span key={i}><bdi className="whitespace-nowrap">{part}</bdi></span>)}</span> : null}
        {walked ? <span className="r58-wdate"><bdi>{walked}</bdi></span> : null}
      </span>
    </>
  );
}
