"use client";

import type { WalksSummary } from "@/lib/hooks/useWalksSummary";

export type WalksTabId = "saved" | "walked" | "friends";

const COPY = {
  en: { saved: "Saved", walked: "Walked", friends: "Friends", label: "Filter walks" },
  he: { saved: "שמורים", walked: "הושלמו", friends: "חברים", label: "סינון מסלולים" },
} as const;

/** Saved / Walked / Friends (round 36): one 50px segment, the selected tab a white pill, the count a lighter second word once it is known. */
export function WalksTabs({ lang, value, summary, onChange }: { lang: "he" | "en"; value: WalksTabId; summary: WalksSummary | null; onChange: (id: WalksTabId) => void }) {
  const t = COPY[lang];
  const items: { id: WalksTabId; label: string; count: number | undefined }[] = [
    { id: "saved", label: t.saved, count: summary?.saved },
    { id: "walked", label: t.walked, count: summary?.walked },
    { id: "friends", label: t.friends, count: summary?.friends },
  ];
  return (
    <div role="tablist" aria-label={t.label} className="r36-seg">
      {items.map((item) => (
        <button key={item.id} type="button" role="tab" aria-selected={value === item.id} onClick={() => onChange(item.id)} className={value === item.id ? "on" : ""}>
          <span>{item.label}</span>
          {item.count === undefined ? null : <span>{item.count}</span>}
        </button>
      ))}
    </div>
  );
}
