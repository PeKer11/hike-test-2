import { useState, type ReactNode } from "react";

import { ChatIcon, CloseIcon, DropIcon, FlagIcon, GaugeIcon, RainIcon, ShortcutIcon, SunsetIcon, type IconProps } from "@/components/ui/icons";

export type WalkAlertIcon = "rain" | "water" | "sunset" | "ask" | "shortcut" | "pace" | "finish";

const ALERT_ICONS: Record<WalkAlertIcon, (props: IconProps) => ReactNode> = {
  rain: RainIcon,
  water: DropIcon,
  sunset: SunsetIcon,
  ask: ChatIcon,
  shortcut: ShortcutIcon,
  pace: GaugeIcon,
  finish: FlagIcon,
};

export interface WalkAlertAction {
  label: string;
  onClick: () => void;
  /** The one button that does the thing; everything else is a quiet option. */
  primary?: boolean;
}

export interface WalkAlert {
  /** Changes when the card is about something new, so React re-mounts it. */
  id: string;
  tone: "alert" | "info";
  /**
   * "question": a companion question with answer buttons. Announced politely
   * (not as an alert), a compact card (two answers in a row, the rest behind "More"), and `footnote`
   * carries a data credit.
   */
  variant?: "question";
  /** Small credit line under a question (e.g. weather data attribution). */
  footnote?: string;
  /** Which glyph of the icon set leads the card (never a text emoji). */
  icon?: WalkAlertIcon;
  title: string;
  /** A place name (user-edited map data): shown with dir="auto" under the title. */
  subject?: string;
  body?: string;
  /** One extra line under the body ("While you're here: …"); place names, so dir="auto". */
  note?: string;
  actions: WalkAlertAction[];
  /**
   * A question only: the card's ✕ ("not now"). Without it the card shows no ✕. The caller also uses it when the card
   * folds away unanswered.
   */
  onDismiss?: () => void;
  /** Words for the ✕ and the "more answers" button of a question (the card has no language of its own). */
  dismissLabel?: string;
  moreLabel?: string;
  /**
   * The first this-many actions name a place, which does not fit side by side on a phone. A question with 2 or 3 shows them
   * all, one under the other, and the rest wait behind "More". The plain card gives each a full row, the rest under them.
   */
  optionCount?: number;
}

/** A question shows its first two answers; the rest wait behind "More". */
const VISIBLE_ANSWERS = 2;

const PRIMARY_BTN = "min-h-10 flex-1 rounded-lg bg-terra px-3 py-1.5 text-[13px] font-semibold text-on-accent transition hover:bg-terra/90";
const QUIET_BTN = "min-h-10 flex-1 rounded-lg border border-forest/25 px-3 py-1.5 text-[13px] font-semibold text-forest transition hover:bg-forest/10";

/**
 * A companion question, kept short so the sheet stays low and the route stays in view: the title on at most two lines,
 * the first two answers in one row, a ✕ for "not now", and any further answer behind "More" (expands in place).
 */
function QuestionCard({ alert }: { alert: WalkAlert }) {
  const [more, setMore] = useState(false);
  const stacked = (alert.optionCount ?? 0) > VISIBLE_ANSWERS - 1;
  const visible = stacked ? alert.optionCount! : VISIBLE_ANSWERS;
  const shown = alert.actions.slice(0, visible);
  const rest = alert.actions.slice(visible);
  const accent = alert.tone === "alert" ? "border-red-500/70" : "border-forest/25";
  const button = (action: WalkAlertAction) => (
    <button key={action.label} type="button" onClick={action.onClick} className={action.primary ? PRIMARY_BTN : QUIET_BTN}>
      {action.label}
    </button>
  );
  return (
    <div
      role="group"
      aria-live="polite"
      data-variant="question"
      className={`pointer-events-auto rounded-2xl border-s-4 ${accent} bg-cream/95 px-3 py-2 text-forest shadow-[0_4px_20px_rgba(30,61,47,0.12)] backdrop-blur`}
    >
      <div className="flex items-start gap-2">
        {alert.icon ? (
          <span aria-hidden className="mt-0.5 shrink-0">
            {ALERT_ICONS[alert.icon]({ className: "h-5 w-5" })}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug">{alert.title}</p>
          {alert.subject ? (
            <p dir="auto" className="truncate text-[13px] text-forest">
              {alert.subject}
            </p>
          ) : null}
        </div>
        {alert.onDismiss ? (
          <button
            type="button"
            data-testid="question-dismiss"
            aria-label={alert.dismissLabel ?? "Not now"}
            onClick={alert.onDismiss}
            className="-me-1 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-forest/70 hover:bg-forest/10"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      {alert.actions.length > 0 ? (
        <div className={stacked ? "mt-1.5 flex flex-col gap-2" : "mt-1.5 flex gap-2"}>
          {shown.map(button)}
          {rest.length > 0 && !more ? (
            <button
              type="button"
              data-testid="question-more"
              aria-expanded={false}
              onClick={() => setMore(true)}
              className="min-h-10 shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-terra"
            >
              {alert.moreLabel ?? "More"}
            </button>
          ) : null}
        </div>
      ) : null}
      {more && rest.length > 0 ? <div className="mt-2 flex flex-wrap gap-2">{rest.map(button)}</div> : null}
      {alert.footnote ? <p className="mt-1 truncate text-[13px] leading-tight text-charcoal/50">{alert.footnote}</p> : null}
    </div>
  );
}

/**
 * The one card that may sit above the stats bar during a walk. A single slot, not
 * a stack: a walker looking at a phone on the move can take in one question at a
 * time, so the caller decides which of off-route, a pace question or a pace offer
 * wins and hands over just that.
 */
export function WalkAlertCard({ alert }: { alert: WalkAlert }) {
  if (alert.variant === "question") return <QuestionCard alert={alert} />;
  const accent =
    alert.tone === "alert" ? "border-red-500/70" : "border-forest/25";

  return (
    <div
      role="alert"
      className={`pointer-events-auto rounded-2xl border-s-4 ${accent} bg-cream/95 p-3 text-forest shadow-[0_4px_20px_rgba(30,61,47,0.12)] backdrop-blur`}
    >
      <div className="flex items-start gap-2">
        {alert.icon ? (
          <span aria-hidden className="mt-px shrink-0">
            {ALERT_ICONS[alert.icon]({ className: "h-5 w-5" })}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug">{alert.title}</p>
          {alert.subject ? (
            <p dir="auto" className="mt-0.5 truncate text-sm text-forest">
              {alert.subject}
            </p>
          ) : null}
          {alert.body ? (
            <p className="mt-0.5 text-[13px] leading-snug text-charcoal/70">
              {alert.body}
            </p>
          ) : null}
          {alert.note ? (
            <p dir="auto" className="mt-1 text-[13px] leading-snug text-forest">
              {alert.note}
            </p>
          ) : null}
        </div>
      </div>
      {alert.actions.length > 0 ? (
        <div
          className="mt-2 flex flex-wrap gap-2"
        >
          {alert.actions.map((action, i) => (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              className={`${i < (alert.optionCount ?? 0) ? "grow basis-full" : "flex-1"} ${
                action.primary
                  ? "rounded-lg bg-terra px-3 py-2 text-[13px] font-semibold text-on-accent transition hover:bg-terra/90"
                  : "rounded-lg border border-forest/25 px-3 py-2 text-[13px] font-semibold text-forest transition hover:bg-forest/10"
              }`}
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
