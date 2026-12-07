"use client";

import { useEffect, useId, useState } from "react";

import { BTN_ALT_SM } from "@/components/ui/panel-style";

type Learned = { feature: string; text: string; he: string };

const COPY = {
  en: { title: "What the app learned about your walks", reset: "Reset", done: "Reset. The app starts again from your settings.", failed: "Couldn't reset. Try again." },
  he: { title: "מה האפליקציה למדה על ההליכות שלך", reset: "איפוס", done: "אופס. האפליקציה מתחילה שוב מההגדרות שלך.", failed: "לא הצלחנו לאפס. נסו שוב." },
} as const;

/**
 * The route scorer's learned preferences (§16.5), with Reset. The server decides whether it shows at all: only with
 * ROUTE_RANKER on, for a signed-in walker, after 5 learned events. Otherwise this renders nothing.
 */
export function RouteTasteSection({ lang = "en" }: { lang?: "he" | "en" }) {
  const headingId = useId();
  const [top, setTop] = useState<Learned[] | null>(null);
  const [state, setState] = useState<"idle" | "working" | "done" | "failed">("idle");
  const t = COPY[lang];

  useEffect(() => {
    let live = true;
    fetch("/api/route-taste")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { show?: boolean; top?: Learned[] } | null) => {
        if (live && body?.show && Array.isArray(body.top) && body.top.length) setTop(body.top);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!top) return null;
  const reset = () => {
    setState("working");
    fetch("/api/route-taste", { method: "DELETE" })
      .then((res) => setState(res.ok ? "done" : "failed"))
      .catch(() => setState("failed"));
  };

  return (
    <section aria-labelledby={headingId} className="space-y-2 border-t border-tk-hair pt-3">
      <h3 id={headingId} className="text-[15px] font-semibold text-tk-ink">
        {t.title}
      </h3>
      {state === "done" ? (
        <p className="text-[13px] text-charcoal/70">{t.done}</p>
      ) : (
        <>
          <ul className="list-disc space-y-1 ps-5 text-[15px] text-tk-ink">
            {top.map((x) => (
              <li key={x.feature}>{lang === "he" ? x.he : x.text}</li>
            ))}
          </ul>
          <button type="button" disabled={state === "working"} onClick={reset} className={BTN_ALT_SM}>
            {t.reset}
          </button>
          {state === "failed" ? <p className="text-[13px] text-charcoal/70">{t.failed}</p> : null}
        </>
      )}
    </section>
  );
}
