"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { R58Icon } from "@/components/ui/r58-icons";
import { useBackToClose } from "@/lib/hooks/useBackToClose";

/**
 * The walk chat over the whole screen: it is either this or closed, never a half sheet. It sits on the body, above the
 * tab bar, and follows the visible area so the input stays on top of the keyboard. The phone's Back returns to the map.
 */
export function WalkChatScreen({ lang, eyebrow, title, backLabel, onClose, children }: { lang: "he" | "en"; /** Round 59: the quiet line over the title ("Next stop:"). */ eyebrow?: string; title: string; backLabel: string; onClose: () => void; children: ReactNode }) {
  useBackToClose(true, onClose, "traikeWalkChat");
  const [visible, setVisible] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    const read = () => setVisible(vv ? { top: vv.offsetTop, height: vv.height } : null);
    read();
    vv?.addEventListener("resize", read);
    vv?.addEventListener("scroll", read);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      vv?.removeEventListener("resize", read);
      vv?.removeEventListener("scroll", read);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={[eyebrow, title].filter(Boolean).join(" ") || backLabel}
      dir={lang === "he" ? "rtl" : "ltr"}
      data-testid="walk-chat-screen"
      className="r59-chat fixed inset-x-0 z-[1100] flex flex-col pt-[env(safe-area-inset-top)]"
      style={{ top: visible?.top ?? 0, height: visible ? visible.height : "100dvh" }}
    >
      <div className="r59-talktop mx-auto w-full max-w-[720px] flex-none">
        <div dir="auto" className="min-w-0">
          {eyebrow ? <span className="quiet">{eyebrow}</span> : null}
          <strong className="truncate">{title}</strong>
        </div>
        <button type="button" onClick={onClose} className="r59-back">
          <R58Icon name="next" size="sm" />
          {backLabel}
        </button>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-[720px] flex-1 flex-col">{children}</div>
    </div>,
    document.body,
  );
}
