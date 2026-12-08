import type { ReactNode, SyntheticEvent } from "react";

import { WalkIcon } from "@/components/shell/icons";
import { ChatIcon, StrollerIcon, WheelchairIcon } from "@/components/ui/icons";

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
}: {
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
    return (
      <div data-testid="walk-turn-deck" data-variant="compact" className="tk-turn-deck -mx-4 flex h-11 items-center gap-2 px-4 pt-2">
        <p data-testid="walk-next-stop" dir="auto" className="min-w-0 flex-1 truncate text-[16px] font-semibold">
          {label} · <bdi>{name}</bdi>
          {minutes !== null ? (
            <>
              {" · "}
              <bdi>{minutes}</bdi> {minUnit}
            </>
          ) : null}
        </p>
        {ask ? (
          <DeckButton label={ask.label} testId="walk-mini-ask" onPress={ask.onOpen} className="-my-2 -me-2 grid h-11 w-11 shrink-0 place-items-center">
            <ChatIcon className="h-6 w-6" />
          </DeckButton>
        ) : null}
      </div>
    );
  }
  const Gear = access?.mode === "wheelchair" ? WheelchairIcon : StrollerIcon;
  const square = "grid h-12 w-12 place-items-center rounded-[6px] border border-[var(--tk-hair)] bg-[var(--tk-cream)] text-[var(--tk-tk-ink)] shadow-[0_2px_0_var(--tk-lip)]";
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
  return (
    <div data-testid="walk-turn-deck" data-variant="full" className="tk-turn-deck -mx-4 flex flex-col gap-2.5 px-4 pb-3.5 pt-8">
      {minutes !== null ? (
        <div className="grid grid-cols-[48px_1fr_48px] items-center gap-3">
          {chevron ?? gear ?? (
            <span aria-hidden className={square}>
              <WalkIcon className="h-6 w-6" />
            </span>
          )}
          <p className="flex min-w-0 items-baseline gap-1.5">
            <bdi className="font-app-serif text-[54px] font-semibold leading-[0.88] tracking-[-0.03em] tabular-nums [font-variation-settings:'SOFT'_100,'WONK'_1]">{minutes}</bdi>
            <span className="text-[18px] font-semibold leading-none">{minUnit}</span>
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/traike/3d/pin.png" alt="" aria-hidden className="h-[46px] w-[46px] justify-self-end object-contain drop-shadow-[0_6px_10px_rgba(27,38,32,0.32)]" />
        </div>
      ) : null}
      <div
        data-testid="walk-next-stop"
        dir="auto"
        className={`flex items-center justify-between gap-2 text-[16px] font-semibold ${minutes !== null ? "border-t border-[rgba(255,245,232,0.22)] pt-2" : ""}`}
      >
        {minutes === null ? chevron ?? gear : null}
        <span className="min-w-0 truncate">
          {label} · <bdi>{name}</bdi>
        </span>
        {minutes !== null ? (
          <span className="tk-time-tag shrink-0">
            {arriveLabel ? <>{arriveLabel} </> : null}
            <bdi dir="ltr">{etaClock(minutes)}</bdi>
          </span>
        ) : null}
      </div>
    </div>
  );
}
