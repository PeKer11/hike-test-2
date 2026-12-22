import type { ReactNode, SyntheticEvent } from "react";

import { R58Icon } from "@/components/ui/r58-icons";
import { StrollerIcon, WheelchairIcon } from "@/components/ui/icons";

/** A button on the deck: its press must not start a sheet drag, nor its click open or close the sheet. */
function DeckButton({ label, testId, className, onPress, children }: { label: string; testId: string; className: string; onPress: () => void; children: ReactNode }) {
  const keep = (e: SyntheticEvent) => e.stopPropagation();
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testId}
      className={`relative z-20 ${className}`}
      onPointerDown={keep}
      onPointerUp={keep}
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
    >
      {children}
    </button>
  );
}

/** The clock time `minutes` from now, as 24-hour HH:MM (digits only, so it reads the same in Hebrew). */
export function etaClock(minutes: number, now = Date.now()): string {
  const at = new Date(now + minutes * 60_000);
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/**
 * The live walk's deck (round 13 mockup C): the pine-to-sunset band at the top of the sheet. A big
 * number of minutes to the next stop with the 3D pin, then one line naming the stop with its arrival
 * time. The app has no turn-by-turn data, so there is no turn arrow: the glyph is the walker.
 */
export function WalkTurnDeck({
  label,
  name,
  minutes,
  minUnit,
  arriveLabel,
  compact = false,
  ask,
  access,
  collapse,
  stopOf,
  onMore,
  moreLabel,
}: {
  /** Round 58: "2 of 3", after the label. */
  stopOf?: string;
  /** Round 58: the ••• button at the end of the title (the walk's controls sheet). */
  onMore?: () => void;
  moreLabel?: string;
  /** The mini bar's way to the chat. */
  ask?: { label: string; onOpen: () => void };
  /** The details sheet's deck: a chevron in the walker glyph's place that goes back to the walk. */
  collapse?: { label: string; onPress: () => void };
  /** The walk is routed for a stroller / wheelchair: its glyph takes the walker's place, and a tap explains it. */
  access?: { mode: "stroller" | "wheelchair"; label: string; onOpen: () => void };
  /** Says what the clock at the end of the line is. */
  arriveLabel?: string;
  /** Chat mode: one 44px line ("next: X · 7 min") so the chat gets the room. */
  compact?: boolean;
  /** "Next stop" in the walker's language. */
  label: string;
  name: string;
  /** Minutes to the stop; null when the distance is not known yet. */
  minutes: number | null;
  minUnit: string;
}) {
  if (compact) {
    // Round 59: the full map's next-stop card (design .strip59): the stop, the minutes, and a round orange Ask.
    return (
      <div data-testid="walk-turn-deck" data-variant="compact" className="tk-turn-deck r59-strip">
        <p data-testid="walk-next-stop" dir="auto" className="r59-stripname">
          <span className="r58-quiet">{label}</span>
          <strong><bdi>{name}</bdi></strong>
        </p>
        {minutes !== null ? (
          <span className="r59-eta">
            <bdi>{minutes}</bdi> {minUnit}
          </span>
        ) : null}
        {ask ? (
          <DeckButton label={ask.label} testId="walk-mini-ask" onPress={ask.onOpen} className="r59-chatbtn">
            <R58Icon name="chat" />
          </DeckButton>
        ) : null}
      </div>
    );
  }
  const Gear = access?.mode === "wheelchair" ? WheelchairIcon : StrollerIcon;
  const square = "r58-round";
  const chevron = collapse ? (
    <DeckButton label={collapse.label} testId="walk-deck-collapse" onPress={collapse.onPress} className={`${square} shrink-0`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-6 w-6">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </DeckButton>
  ) : null;
  const gear = access ? (
    <DeckButton label={access.label} testId="walk-access-glyph" onPress={access.onOpen} className={`${square} shrink-0`}>
      <Gear className="h-7 w-7" />
    </DeckButton>
  ) : null;
  const more = onMore ? (
    <DeckButton label={moreLabel ?? "···"} testId="walk-deck-more" onPress={onMore} className={`${square} shrink-0`}>
      <R58Icon name="more" />
    </DeckButton>
  ) : null;
  return (
    <div data-testid="walk-turn-deck" data-variant="full" className="tk-turn-deck r58-deck">
      <div className="r58-between">
        <div className="r58-grow">
          <span className="r58-quiet">{label}{stopOf ? `\u3000${stopOf}` : ""}</span>
          <h2 data-testid="walk-next-stop" dir="auto"><bdi>{name.replace(/^\d+\.\s+/, "")}</bdi></h2>
        </div>
        {chevron ?? more ?? gear}
        {chevron && gear ? gear : null}
      </div>
      {minutes !== null ? <span className="sr-only">{minutes} {minUnit}{arriveLabel ? `, ${arriveLabel} ${etaClock(minutes)}` : ""}</span> : null}
    </div>
  );
}
