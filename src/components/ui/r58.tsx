"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { R58Icon, type R58IconName } from "@/components/ui/r58-icons";

/** Round-58 primitives (design: group, line, switcher, toggle, meta, stats, sheet). Styles live in app/r58.css. */

export function Group({ children, icons = true, className = "" }: { children: ReactNode; icons?: boolean; className?: string }) {
  return <div className={`r58-group${icons ? " icons" : ""}${className ? " " + className : ""}`}>{children}</div>;
}

export function GroupTitle({ children }: { children: ReactNode }) {
  return <h3 className="r58-title">{children}</h3>;
}

/** A row: icon, label, value, then a chevron (when it is a button) or a custom tail (switcher, toggle, field). */
export function Line({ icon, label, value, onClick, tail, testId, expanded, disabled }: { icon?: R58IconName; label: ReactNode; value?: ReactNode; onClick?: () => void; tail?: ReactNode; testId?: string; expanded?: boolean; disabled?: boolean }) {
  const inner = (
    <>
      {icon ? <R58Icon name={icon} /> : null}
      <span className="grow">{label}</span>
      {value !== undefined && value !== null ? <span className="value">{value}</span> : null}
      {tail ?? (onClick ? <R58Icon name="next" size="sm" className="r58-fwd mute" /> : null)}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="r58-line" onClick={onClick} data-testid={testId} aria-expanded={expanded} disabled={disabled}>
        {inner}
      </button>
    );
  }
  return <div className="r58-line" data-testid={testId}>{inner}</div>;
}

export function Switcher<T extends string>({ label, value, onChange, items }: { label: string; value: T; onChange: (id: T) => void; items: { id: T; label: ReactNode; aria?: string }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="r58-switcher">
      {items.map((it) => (
        <button key={it.id} type="button" role="radio" aria-checked={value === it.id} aria-label={it.aria} className={value === it.id ? "on" : ""} onClick={() => onChange(it.id)}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle58({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="r58-toggle" onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

/** Inline facts with the design's separators (no middle dots). */
export function Meta({ items }: { items: ReactNode[] }) {
  return (
    <div className="r58-meta">
      {items.filter((x) => x !== null && x !== undefined && x !== false).map((x, i) => (
        <span key={i}>{x}</span>
      ))}
    </div>
  );
}

export function Stats({ items }: { items: { label: string; value: ReactNode; unit?: string }[] }) {
  return (
    <div className="r58-stats">
      {items.map((s) => (
        <div key={s.label}>
          <span className="r58-quiet">{s.label}</span>
          <strong>
            <bdi>{s.value}</bdi>
            {s.unit ? <span className="unit">{s.unit}</span> : null}
          </strong>
        </div>
      ))}
    </div>
  );
}

/** A bottom sheet: grip, title, close, scrim. Esc and the scrim close it; focus moves in and returns. */
export function Sheet({ open, onClose, title, closeLabel, dir, children, testId }: { open: boolean; onClose: () => void; title: string; closeLabel: string; dir: "rtl" | "ltr"; children: ReactNode; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => ref.current?.querySelector<HTMLElement>("[data-sheet-close]")?.focus({ preventScroll: true }), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="r58-overlay" dir={dir}>
      <button type="button" tabIndex={-1} aria-label={closeLabel} className="r58-scrim" onClick={() => closeRef.current()} />
      <section ref={ref} role="dialog" aria-modal="true" aria-label={title} className="r58-sheet" data-testid={testId}>
        <span className="grip" aria-hidden />
        <div className="sheetHead">
          <h2>{title}</h2>
          <button type="button" data-sheet-close aria-label={closeLabel} className="r58-round" onClick={() => closeRef.current()}>
            <R58Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </div>,
    document.body,
  );
}
