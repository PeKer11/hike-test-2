"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useBackToClose } from "@/lib/hooks/useBackToClose";

/**
 * The walk chat over the whole screen: it is either this or closed, never a half sheet. It sits on the body, above the
 * tab bar, and follows the visible area so the input stays on top of the keyboard. The phone's Back returns to the map.
 */
export function WalkChatScreen({ lang, title, backLabel, onClose, children }: { lang: "he" | "en"; title: string; backLabel: string; onClose: () => void; children: ReactNode }) {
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
      aria-label={title || backLabel}
      dir={lang === "he" ? "rtl" : "ltr"}
      data-testid="walk-chat-screen"
      className="fixed inset-x-0 z-[1100] flex flex-col bg-paper pt-[env(safe-area-inset-top)] font-app-sans text-charcoal"
      style={{ top: visible?.top ?? 0, height: visible ? visible.height : "100dvh" }}
    >
      <div className="mx-auto flex w-full max-w-[720px] flex-none items-center justify-between gap-3 border-b border-charcoal/10 px-4 py-2">
        <span dir="auto" className="min-w-0 truncate text-[15px] font-semibold">
          {title}
        </span>
        <button type="button" onClick={onClose} className="tk-btn tk-btn-secondary tk-btn-sm !w-auto shrink-0">
          {backLabel}
        </button>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-[720px] flex-1 flex-col px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2">{children}</div>
    </div>,
    document.body,
  );
}
