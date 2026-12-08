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
