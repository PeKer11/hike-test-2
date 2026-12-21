"use client";

import { useMemo } from "react";

import { R58Icon } from "@/components/ui/r58-icons";
import { MiniRoute } from "@/components/walks/MiniRoute";
import { RouteCover } from "@/components/walks/RouteCover";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import { routeOf } from "@/lib/walks/walk-again";
import { displayWalkTitle, titleForWalk } from "@/lib/walks/walk-history";

/** The walk's name as the cards say it. Only a generated title is shortened to its first stop; a name the walker wrote stays whole. */
export function walkName(walk: SavedWalk, lang: "he" | "en"): { name: string; automatic: boolean } {
  const created = new Date(walk.createdAt);
  const first = walk.stops[0]?.name;
  const title = displayWalkTitle(walk, lang);
  const automatic = Boolean(first) && Number.isFinite(created.getTime()) && title === titleForWalk(walk.stops, created, lang);
  return { name: (automatic && first ? first : title).replace(/\s·\s/g, ", "), automatic };
}

export function WalkSummary({ walk, lang, parts, walked, cover = false }: {
  walk: SavedWalk;
  lang: "he" | "en";
  parts: readonly (string | null)[];
  walked?: string | null;
  /** The library card: the route on a real map across the top, as in the design. Home keeps the small line drawing. */
  cover?: boolean;
}) {
  const created = new Date(walk.createdAt);
  const first = walk.stops[0]?.name;
  const count = walk.stops.length;
  const title = displayWalkTitle(walk, lang);
  const { name: shown, automatic } = walkName(walk, lang);
  const stops = lang === "he"
    ? count === 1 ? "תחנה אחת" : `${count} תחנות`
    : count === 1 ? "1 stop" : `${count} stops`;
  const route = useMemo(() => routeOf(walk), [walk]);
  const name = <bdi>{shown}</bdi>;
  const day = <bdi>{created.toLocaleDateString(lang === "he" ? "he-IL" : "en", { month: "short", day: "numeric" })}</bdi>;

  if (cover) {
    return (
      <>
        <RouteCover geometry={route} stops={walk.stops} />
        <span className="r58-coverinfo">
          <span className="r58-coverhead">
            <b className="r58-wtitle">{name}</b>
            {walked ? <span className="r58-wdate"><bdi>{walked}</bdi></span> : automatic ? <span className="r58-wdate">{day}</span> : null}
          </span>
          <span className="r58-meta">
            {parts.map((part, i) => <span key={i}><bdi className="whitespace-nowrap">{part}</bdi></span>)}
            {count > 0 ? <span className="whitespace-nowrap">{stops}</span> : null}
          </span>
        </span>
      </>
    );
  }

  return (
    <>
      <span className="r58-minibtn r58-mapmini" aria-hidden>
        <MiniRoute geometry={route} />
      </span>
      <span className="r58-grow">
        <b className="r58-wtitle">{name}</b>
        {!automatic && first && first !== title ? (
          <span className="r58-wstop"><R58Icon name="pin" size="sm" /><bdi>{first}</bdi></span>
        ) : null}
        {parts.length > 0 ? <span className="r58-meta r58-facts">{parts.map((part, i) => <span key={i}><bdi className="whitespace-nowrap">{part}</bdi></span>)}</span> : null}
        {walked ? <span className="r58-wdate"><bdi>{walked}</bdi></span> : null}
      </span>
    </>
  );
}
