"use client";

import Link from "next/link";

import { R58Icon } from "@/components/ui/r58-icons";
import { useStartLabel } from "@/components/shell/LocationChip";

/** The Plan page's header: the same word mark and city capsule as Home (the `.r33-top` classes), so the two screens share one look.
 *  The word mark stays the link to the landing page it was in the old band; the capsule is the old location chip's action. */
export function PlanTopBar({ lang, onCity }: { lang: "he" | "en"; onCity: () => void }) {
  const label = useStartLabel(lang);
  const dir = lang === "he" ? "rtl" : "ltr";
  return (
    <div className="r35-planhead r33-top">
      <Link href="/" className="r33-wm">TRAIKE</Link>
      <button type="button" onClick={onCity} className="r33-city" dir={dir}>
        <R58Icon name="pin" size="sm" />
        <span>{label}</span>
        <R58Icon name="down" size="sm" />
      </button>
    </div>
  );
}
