"use client";

import { chipCell } from "@/components/ui/panel-style";
import { versionLabel } from "@/lib/walk/plan-versions";

const TITLE: Record<"en" | "he", string> = { en: "Walks you built", he: "הליכות שבנית" };

/** The walks built in this Plan visit, newest last; tap one to go back to it. Shown by the planner from two versions on. */
export function PlanVersionsBar({
  items,
  currentId,
  lang,
  disabled,
  onSelect,
}: {
  items: { id: number; stops: number; minutes: number }[];
  currentId: number | null;
  lang: "en" | "he";
  disabled?: boolean;
  onSelect: (id: number) => void;
}) {
  return (
    <div role="group" aria-label={TITLE[lang]} data-testid="plan-versions" className="flex gap-2 overflow-x-auto pb-1 text-[13px]">
      {items.map((v) => (
        <button
          key={v.id}
          type="button"
          aria-pressed={v.id === currentId}
          disabled={disabled}
          onClick={() => onSelect(v.id)}
          className={`${chipCell(v.id === currentId)} shrink-0 whitespace-nowrap`}
        >
          {versionLabel(v, lang)}
        </button>
      ))}
    </div>
  );
}

const STEPPER: Record<"en" | "he", { of: (n: number, total: number) => string; prev: string; next: string }> = {
  en: { of: (n, total) => `Version ${n} of ${total}`, prev: "Previous version", next: "Next version" },
  he: { of: (n, total) => `גרסה ${n} מתוך ${total}`, prev: "הגרסה הקודמת", next: "הגרסה הבאה" },
};

/** The same versions as a stepper in the stops list's title bar: "Version 2 of 3" with a step to each side. */
export function PlanVersionStepper({
  items,
  currentId,
  lang,
  disabled,
  onSelect,
}: {
  items: { id: number; stops: number; minutes: number }[];
  currentId: number | null;
  lang: "en" | "he";
  disabled?: boolean;
  onSelect: (id: number) => void;
}) {
  const t = STEPPER[lang];
  const at = Math.max(0, items.findIndex((v) => v.id === currentId));
  const step = (to: number) => (
    <button
      type="button"
      aria-label={to < at ? t.prev : t.next}
      disabled={disabled || to < 0 || to >= items.length}
      onClick={() => onSelect(items[to].id)}
      className="tk-iconbtn disabled:opacity-30"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`h-5 w-5 ${to < at ? "" : "-scale-x-100"} rtl:-scale-x-100`}>
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
  );
  return (
    <div role="group" aria-label={t.of(at + 1, items.length)} data-testid="plan-versions" className="flex items-center text-[15px] font-semibold tabular-nums">
      {step(at - 1)}
      <span>{t.of(at + 1, items.length)}</span>
      {step(at + 1)}
    </div>
  );
}
