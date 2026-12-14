"use client";

import { useEffect, useState, type CSSProperties } from "react";

export const SPLASH_KEY = "traike.splashSeen";

/**
 * Round 34 opening: footsteps walk up the screen, a pin drops, two rings ripple, TRAIKE opens up. Shown once per app launch
 * (sessionStorage), about 2.2 s, then it fades out over Home. A tap skips it. With reduced motion: the final frame for 600 ms.
 */
export function Splash() {
  const [phase, setPhase] = useState<"off" | "show" | "fade">("show");

  // Rendered by the server and hidden by CSS before first paint when this session has already seen it (see SPLASH_INIT_SCRIPT).
  useEffect(() => {
    if (document.documentElement.hasAttribute("data-splash-seen")) {
      setPhase("off");
      return;
    }
    try {
      window.sessionStorage.setItem(SPLASH_KEY, "1");
    } catch {
      // blocked: the init script already hid it
    }
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const toFade = window.setTimeout(() => setPhase("fade"), reduced ? 600 : 2300);
    return () => window.clearTimeout(toFade);
  }, []);

  useEffect(() => {
    if (phase !== "fade") return;
    const id = window.setTimeout(() => setPhase("off"), 450);
    return () => window.clearTimeout(id);
  }, [phase]);

  if (phase === "off") return null;
  return (
    <div
      className={`r34-splash${phase === "fade" ? " is-fading" : ""}`}
      data-testid="splash"
      role="presentation"
      onClick={() => setPhase((p) => (p === "show" ? "fade" : p))}
    >
      <div className="sp-art">
        <svg viewBox="0 0 390 844" width="390" height="844" aria-hidden><g transform="translate(0 -40)">
<g transform="translate(92.3 590.4) rotate(-14.4) scale(1.25) scale(-1 1)"><g className="sp-fp" style={{ "--d": "0.2s", "--o": "0.54" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(103.3 544.2) rotate(-3.0) scale(1.25)"><g className="sp-fp" style={{ "--d": "0.289s", "--o": "0.57" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(77.8 504.0) rotate(-16.9) scale(1.25) scale(-1 1)"><g className="sp-fp" style={{ "--d": "0.379s", "--o": "0.61" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(89.0 457.9) rotate(0.1) scale(1.25)"><g className="sp-fp" style={{ "--d": "0.469s", "--o": "0.65" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(68.1 415.1) rotate(-7.2) scale(1.25) scale(-1 1)"><g className="sp-fp" style={{ "--d": "0.554s", "--o": "0.69" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(89.8 373.1) rotate(18.0) scale(1.25)"><g className="sp-fp" style={{ "--d": "0.635s", "--o": "0.73" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(125.7 299.3) rotate(49.6) scale(1.25)"><g className="sp-fp" style={{ "--d": "0.828s", "--o": "0.78" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(159.9 268.0) rotate(99.0) scale(1.25) scale(-1 1)"><g className="sp-fp" style={{ "--d": "0.893s", "--o": "0.82" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(177.0 311.9) rotate(165.8) scale(1.25)"><g className="sp-fp" style={{ "--d": "0.945s", "--o": "0.87" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
<g transform="translate(203.5 350.8) rotate(168.1) scale(1.25) scale(-1 1)"><g className="sp-fp" style={{ "--d": "0.985s", "--o": "0.92" } as CSSProperties}><path d="M0-12C6-12 7.4-6.2 6.6-1.2 5.9 2.9 3.6 4.4 0 4.4-3.6 4.4-5.9 2.9-6.6-1.2-7.4-6.2-6-12 0-12Z"/><ellipse cx=".4" cy="9.6" rx="4.1" ry="4.5"/></g></g>
      <circle className="sp-stop sp-s1" cx="105" cy="630" r="7" fill="none" stroke="#fff" strokeWidth="3"/>
      <circle className="sp-stop sp-s2" cx="100" cy="320" r="7" fill="none" stroke="#fff" strokeWidth="3"/>
      <circle className="sp-halo" cx="195" cy="384" r="22"/>
      <circle className="sp-ring sp-r1" cx="195" cy="384" r="14"/>
      <circle className="sp-ring sp-r2" cx="195" cy="384" r="14"/>
      <circle className="sp-pin" cx="195" cy="384" r="11" fill="#fff"/>
    </g></svg>
        <div className="sp-name">TRAIKE</div>
      </div>
    </div>
  );
}
