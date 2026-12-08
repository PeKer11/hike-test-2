"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { CloseIcon } from "@/components/ui/icons";

const CLOSE_MS = 220;

/**
 * "More": one bottom sheet of grouped rows, opened from a "More" button. It slides and fades in and out (the CSS turns
 * that off under reduced motion). Closes with the X, the scrim and Escape; focus moves into it and goes back to the
 * button that opened it. Rendered in a portal so the tab bar and the map never sit above it.
 */
export function MoreSheet({ open, onClose, title, closeLabel, dir, children }: { open: boolean; onClose: () => void; title: string; closeLabel: string; dir: "rtl" | "ltr"; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (open) {
      // Mount first, then flip the class on the next frame so the slide-in has a start state.
      const mount = window.setTimeout(() => setMounted(true), 0);
      const raf = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setShown(true)));
      return () => {
        window.clearTimeout(mount);
        window.cancelAnimationFrame(raf);
      };
    }
    const hide = window.setTimeout(() => setShown(false), 0);
    const unmount = window.setTimeout(() => setMounted(false), CLOSE_MS);
    return () => {
      window.clearTimeout(hide);
      window.clearTimeout(unmount);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? []);
    const focus = window.setTimeout(() => (ref.current?.querySelector<HTMLElement>("[data-more-close]") ?? focusables()[0] ?? ref.current)?.focus({ preventScroll: true }), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(focus);
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!mounted || typeof document === "undefined") return null;
  return createPortal(
    <div className={shown && open ? "tk-more-open" : ""} dir={dir}>
      <button type="button" tabIndex={-1} aria-label={closeLabel} onClick={() => closeRef.current()} className="tk-more-scrim" />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-testid="more-sheet" className="tk-more-sheet">
        <header className="tk-more-head">
          <h2>{title}</h2>
          <button type="button" data-more-close aria-label={closeLabel} onClick={() => closeRef.current()} className="tk-more-close">
            <CloseIcon className="h-6 w-6" />
          </button>
        </header>
        <div className="tk-more-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** A group title bar inside the sheet. */
export function MoreGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="tk-bar"><span>{title}</span></div>
      {children}
    </section>
  );
}

/** A row: icon, label, then a value and/or a chevron. A button when `onClick` is given, otherwise a plain row holding its own control. */
export function MoreRow({ icon, label, value, chevron = false, onClick, expanded, disabled, children, testId }: { icon: ReactNode; label: string; value?: ReactNode; chevron?: boolean; onClick?: () => void; expanded?: boolean; disabled?: boolean; children?: ReactNode; testId?: string }) {
  const inner = (
    <>
      {icon}
      <span className="lbl">{label}</span>
      {value !== undefined ? <span className="val">{value}</span> : null}
      {chevron ? <span className="chev" aria-hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 rtl:-scale-x-100"><path d="M9 5l7 7-7 7" /></svg></span> : null}
      {children}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="tk-row" onClick={onClick} aria-expanded={expanded} disabled={disabled} data-testid={testId}>
        {inner}
      </button>
    );
  }
  return <div className="tk-row" data-testid={testId}>{inner}</div>;
}

/** A segmented control for a row (on / off, HE / EN, light / dark). */
export function MoreSeg({ label, value, onChange, items }: { label: string; value: string; onChange: (id: string) => void; items: { id: string; label: ReactNode; aria?: string }[] }) {
  return (
    <span role="group" aria-label={label} className="tk-seg">
      {items.map((it) => (
        <button key={it.id} type="button" aria-pressed={value === it.id} aria-label={it.aria} onClick={() => onChange(it.id)} className={`tk-seg-cell${value === it.id ? " is-on" : ""}`}>
          {it.label}
        </button>
      ))}
    </span>
  );
}
