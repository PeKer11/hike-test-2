"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { MapCredits } from "@/components/map/MapCredits";
import { WalkAlertCard, type WalkAlert } from "@/components/walk/WalkAlertCard";
import { R58Icon } from "@/components/ui/r58-icons";
import { WalkChatScreen } from "@/components/walk/WalkChatScreen";
import { CheckIcon, StopIcon, WarnIcon } from "@/components/ui/icons";
import { TraikeLockup } from "@/components/ui/TraikeMark";
import { WalkSheet, type SheetState } from "@/components/walk/WalkSheet";
import { WalkStatsBar, type WalkStatsData } from "@/components/walk/WalkStatsBar";
import { WalkTurnDeck, etaClock } from "@/components/walk/WalkTurnDeck";
import type { LocateState } from "@/lib/geo/locate";
import { walkCopy } from "@/lib/walk/walk-copy";

/** The result of a rebuild, shown for a few seconds above the next-stop line. */
export interface WalkNotice {
  id: number;
  text: string;
  tone: "ok" | "warn";
  action?: { label: string; onClick: () => void };
}

interface WalkHudProps {
  alert: WalkAlert | null;
  notice?: WalkNotice | null;
  /** Shown only while a rough position is really being shared with others; one tap hides it. */
  sharing?: { label: string; hideLabel: string; onHide: () => void } | null;
  /** A card centred over the map area (the off-route card); a sibling of the sheet, never inside it. */
  center?: ReactNode;
  /** The direction options after a collapse; takes the alert's slot (one card, never two). */
  sheet?: ReactNode;
  /** The in-walk chat (the "Ask" pill); shares the bottom row with End walk. A function is told whether to draw the pill or the open, full-screen chat. */
  chat?: ReactNode | ((chat: { open: boolean; setOpen: (open: boolean) => void; /** Full screen: fill it. */ fill?: boolean; /** What was typed and not sent; it outlives a close. */ draft?: { current: string } }) => ReactNode);
  /** Bumps when the chat is opened from outside the sheet (the off-route card's Talk). */
  openTick?: number;
  stats: WalkStatsData | null;
  /** Lock-on state of the real GPS; the chip shows while it is searching or weak, and is hidden once good. */
  gpsState?: LocateState;
  lang?: "he" | "en";
  /** The next unvisited stop and roughly how many minutes away it is. */
  nextStop?: { name: string; minutes: number | null } | null;
  /** Which stop the walker is heading for, of how many; drives the chip floating on the map. */
  stopProgress?: { index: number; total: number } | null;
  /** Shown only when the sheet is dragged to HALF: the stops coming up and the quick actions. */
  half?: ReactNode;
  /** Past HALF (or the layers glyph): the full Details. */
  onDetails: () => void;
  onEndWalk: () => void;
  /** Other data credits that apply now (WorldCover, Open-Meteo), added to the routing credit at the bottom of the sheet. */
  creditExtras?: string[];
  /** The walk is routed for a stroller / wheelchair: a glyph on the deck explains it and can turn it off (`forget` also drops the remembered fact). */
  access?: { mode: "stroller" | "wheelchair"; fromMemory?: boolean; onRemove: (forget: boolean) => void } | null;
  /** Map mode: the sheet is the mini bar and the shell clears the screen. Without an owner the HUD holds it itself. */
  mapFull?: boolean;
  onMapFull?: (on: boolean) => void;
  /** "What's around" the route, on the open sheet. */
  onExplore?: () => void;
  /** Round 58: the ••• button on the deck opens the walk's controls sheet. */
  onMore?: () => void;
  /** Round 58: End opens the app's "End this walk?" sheet (the caller's); without it the old two-tap confirm stays. */
  onEndAsk?: () => void;
  /** Round 58 quick row: Skip the next stop, and Voice on / off (only when the device speaks). */
  onSkip?: () => void;
  voice?: { on: boolean; toggle: () => void } | null;
}

/**
 * Everything the walker sees over the map while walking, as one opaque bottom
 * sheet that paints to the screen edge (safe-area included), so no page
 * background shows around it: the single alert card, the next stop, the live
 * numbers, and Ask / End walk. End walk needs a second tap within 3 s.
 *
 * The sheet publishes its own height as `--hud-h` on the map section so the
 * map ends exactly above it (Google's logo and terms stay visible; Leaflet's
 * attribution is lifted clear of it).
 */
export function WalkHud({ alert, notice = null, sharing = null, center, sheet, chat, stats, gpsState = "idle", lang = "en", nextStop, stopProgress = null, half, openTick = 0, onDetails, onEndWalk, onMore, onEndAsk, onSkip, voice = null, creditExtras, access = null, mapFull, onMapFull, onExplore }: WalkHudProps) {
  const [raised, setSheetState] = useState<Exclude<SheetState, "mini">>("peek");
  const [ownFull, setOwnFull] = useState(false);
  const full = mapFull ?? ownFull;
  const setFull = (on: boolean) => (onMapFull ?? setOwnFull)(on);
  const sheetState: SheetState = full ? "mini" : raised;
  const goTo = (next: SheetState) => {
    if (next !== "mini") setSheetState(next);
    else setSheetState("peek"); // leaving the mini bar lands on peek
    if ((next === "mini") !== full) setFull(next === "mini");
  };
  // Map mode entered from outside (the map's button) also leaves peek underneath.
  useEffect(() => {
    if (full) setSheetState("peek");
  }, [full]);
  // A direction offer lives inside the sheet, so it lifts the mini bar to peek; the off-route card is drawn over the map
  // and does not. Either one steps a raised sheet down to peek.
  const offering = Boolean(sheet);
  const offRoute = Boolean(center);
  const needsRoom = offering || offRoute;
  useEffect(() => {
    if (needsRoom) setSheetState("peek");
  }, [needsRoom]);
  useEffect(() => {
    if (offering && full) setFull(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offering]);
  const [accessOpen, setAccessOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const seenTick = useRef(openTick);
  useEffect(() => {
    if (openTick === seenTick.current) return;
    seenTick.current = openTick;
    setChatOpen(true);
  }, [openTick]);
  const chatDraft = useRef("");
  // An off-route card that goes up while the chat covers the map must be seen. (Its own Talk button opens the chat later.)
  useEffect(() => {
    if (offRoute) setChatOpen(false);
  }, [offRoute]);
  const outerRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  // While the finger holds the sheet the map is not resized every frame: once at the start, once on release.
  const dragging = useRef(false);
  const publishRef = useRef<(() => void) | null>(null);
  const onDragChange = (on: boolean, collapsedH: number) => {
    dragging.current = on;
    const host = outerRef.current?.parentElement;
    const floats = typeof window.matchMedia === "function" && window.matchMedia("(min-width: 768px)").matches;
    if (on) {
      if (host && !floats) host.style.setProperty("--hud-h", `${collapsedH}px`);
    } else publishRef.current?.();
  };
  const [confirmEnd, setConfirmEnd] = useState(false);
  const t = walkCopy.hud.sheet[lang];
  const gpsCopy = walkCopy.hud.gps[lang];
  const gpsLabel =
    gpsState === "searching" ? gpsCopy.searching : gpsState === "denied" ? gpsCopy.denied : gpsState === "coarse" || gpsState === "timeout" || gpsState === "unavailable" ? gpsCopy.weak : null;

  useEffect(() => {
    if (!confirmEnd) return;
    const timer = window.setTimeout(() => setConfirmEnd(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirmEnd]);

  useEffect(() => {
    const stack = stackRef.current;
    // The wrapper's parent: a descendant of the map section (MapView's div) that
    // carries `.walk-hud`, so only a property set there is inherited by Leaflet's
    // controls.
    const host = outerRef.current?.parentElement;
    if (!stack || !host) return;

    // A phone: the sheet is the map's bottom, so the map ends above it (--hud-h). From md it floats over the map: the map
    // keeps its whole height (--hud-h 0), and what is drawn over the map (the off-route card) clears the sheet instead,
    // above it on a tablet (--hud-o) and beside it on a desktop (--hud-w).
    const tablet = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 768px)") : null;
    const desktop = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 1024px)") : null;
    const publish = () => {
      if (dragging.current) return;
      const floats = tablet?.matches ?? false;
      const beside = desktop?.matches ?? false;
      host.style.setProperty("--hud-h", floats ? "0px" : `${stack.offsetHeight}px`);
      if (floats) host.style.setProperty("--hud-o", beside ? "0px" : `${stack.offsetHeight + 40}px`);
      else host.style.removeProperty("--hud-o");
      if (beside) host.style.setProperty("--hud-w", `${stack.offsetWidth + 32}px`);
      else host.style.removeProperty("--hud-w");
    };
    publishRef.current = publish;
    publish();
    tablet?.addEventListener("change", publish);
    desktop?.addEventListener("change", publish);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(publish);
    observer?.observe(stack);
    return () => {
      tablet?.removeEventListener("change", publish);
      desktop?.removeEventListener("change", publish);
      observer?.disconnect();
      for (const name of ["--hud-h", "--hud-o", "--hud-w"]) host.style.removeProperty(name);
    };
  }, []);

  return (
    <div ref={outerRef} className="pointer-events-none absolute inset-0 z-[600]">
      {/* The Traike logo and the stop chip float on the map; the right edge is left clear for the map's button column. */}
      <div dir={lang === "he" ? "rtl" : "ltr"} className="absolute inset-x-0 top-[max(12px,env(safe-area-inset-top))] flex items-center gap-2 pl-3.5 pr-[60px]">
        {/* The logo, not a control: no box, no lip, nothing under it to tap (touches go through to the map). */}
        {full ? null : (
          <TraikeLockup
            data-testid="walk-logo"
            markSize={26}
            textClassName="sr-only"
            className="pointer-events-none shrink-0 select-none text-[#FFF7EC] [text-shadow:0_0_3px_rgba(27,38,32,0.7),0_1px_8px_rgba(27,38,32,0.6)]"
          />
        )}
        {stopProgress && stopProgress.total > 0 ? (
          <span dir="auto" data-testid="walk-stop-chip" className="tk-paper-tag pointer-events-auto !gap-1.5 !px-2.5 !text-[15px]">
            <span aria-hidden className="tk-champagne-ring !border-[var(--tk-tk-ink)] !bg-[var(--tk-cream)]" />
            <span className="min-w-0 truncate">{t.stopOf(stopProgress.index, stopProgress.total)}</span>
            {stats?.timeToFinishMin != null ? (
              <span className="shrink-0 whitespace-nowrap">
                {" · "}{t.ends} <bdi dir="ltr">{etaClock(stats.timeToFinishMin)}</bdi>
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
      {center}
      <WalkSheet
        sheetRef={stackRef}
        state={sheetState}
        onState={goTo}
        onDragChange={onDragChange}
        label={t.handle}
        deck={
          nextStop ? (
            <WalkTurnDeck
              label={t.nextStop}
              name={nextStop.name}
              minutes={nextStop.minutes}
              minUnit={t.minUnit}
              arriveLabel={t.arrive}
              compact={sheetState === "mini"}
              stopOf={stopProgress && stopProgress.total > 0 ? (lang === "he" ? `${stopProgress.index} מתוך ${stopProgress.total}` : `${stopProgress.index} of ${stopProgress.total}`) : undefined}
              onMore={onMore}
              moreLabel={lang === "he" ? "פעולות הליכה" : "Walk controls"}
              ask={typeof chat === "function" ? { label: t.ask, onOpen: () => setChatOpen(true) } : undefined}
              access={access ? { mode: access.mode, label: t.accessLine[access.mode], onOpen: () => setAccessOpen((open) => !open) } : undefined}
            />
          ) : undefined
        }
      >
        {/* At rest the way to the chat is in plain sight: no drag to discover. */}
        {sheetState === "peek" && typeof chat === "function" ? (
          <button
            type="button"
            data-testid="walk-ask-bar"
            onClick={() => setChatOpen(true)}
            className="flex min-h-12 shrink-0 items-center gap-2.5 rounded-full border-[1.5px] border-terra bg-cream px-4 text-start text-[16px] font-semibold text-tk-ink shadow-[0_3px_10px_rgba(196,103,58,0.28)]"
          >
            <R58Icon name="chat" className="r58-askico" />
            <span className="min-w-0 flex-1 truncate">{t.ask}</span>
          </button>
        ) : null}
        {access && accessOpen && sheetState !== "mini" ? (
          <div role="group" data-testid="walk-access-card" className="flex shrink-0 flex-wrap items-center gap-x-2 rounded-2xl bg-forest/10 px-3 py-1 text-[15px] font-medium text-forest">
            <span className="min-w-0 flex-1 py-2">{(access.fromMemory ? t.accessRemembered : t.accessLine)[access.mode]}</span>
            <button
              type="button"
              onClick={() => {
                setAccessOpen(false);
                access.onRemove(Boolean(access.fromMemory));
              }}
              className="min-h-11 shrink-0 rounded-full px-3 font-semibold text-terra"
            >
              {access.fromMemory ? t.accessForget : t.accessOff}
            </button>
            <button type="button" onClick={() => setAccessOpen(false)} className="min-h-11 shrink-0 rounded-full px-3 font-semibold">
              {t.accessKeep}
            </button>
          </div>
        ) : null}
        {sheet ?? (alert ? <WalkAlertCard key={alert.id} alert={alert} /> : null)}
        {gpsLabel && sheetState !== "mini" ? (
          <div
            role="status"
            data-testid="gps-chip"
            className="flex items-center gap-2 self-start rounded-full bg-forest/10 px-3 py-1 text-[13px] font-medium text-forest"
          >
            <span
              aria-hidden
              className={`h-2 w-2 rounded-full ${gpsState === "searching" ? "animate-pulse bg-forest" : "bg-warn"}`}
            />
            {gpsLabel}
          </div>
        ) : null}
        {sharing && sheetState !== "mini" ? (
          <div data-testid="walk-sharing" className="flex items-center justify-between gap-2 rounded-2xl bg-forest/10 px-3 text-[15px] font-medium text-forest">
            <span className="flex items-center gap-2 py-2">
              <span aria-hidden className="h-2 w-2 rounded-full bg-forest" />
              {sharing.label}
            </span>
            <button type="button" onClick={sharing.onHide} className="min-h-11 shrink-0 rounded-full px-3 text-[15px] font-semibold text-terra">
              {sharing.hideLabel}
            </button>
          </div>
        ) : null}
        {notice ? (
          <div
            key={notice.id}
            role="status"
            data-testid="walk-notice"
            className={`flex items-center gap-2 rounded-2xl px-3 py-1 text-[15px] font-medium ${notice.tone === "ok" ? "bg-forest/10 text-forest" : "bg-warn/15 text-tk-ink"}`}
          >
            {notice.tone === "ok" ? <CheckIcon className="h-[18px] w-[18px] shrink-0" /> : <WarnIcon className="h-[18px] w-[18px] shrink-0" />}
            <span dir="auto" className="min-w-0 flex-1 py-2">{notice.text}</span>
            {notice.action ? (
              <button type="button" onClick={notice.action.onClick} className="min-h-11 shrink-0 rounded-full px-3 text-[15px] font-semibold text-terra">
                {notice.action.label}
              </button>
            ) : null}
          </div>
        ) : null}
        {stats && sheetState !== "mini" ? <WalkStatsBar stats={stats} lang={lang} /> : null}
        {sheetState === "half" || sheetState === "full" ? (
          <div className="r58-quick">
            {typeof chat === "function" ? <div className="r58-askrow">{chat({ open: false, setOpen: setChatOpen })}</div> : <div className="r58-askrow">{chat}</div>}
            {voice ? (
              <button type="button" className="r58-plain" aria-pressed={voice.on} onClick={voice.toggle}>
                <R58Icon name={voice.on ? "audio" : "mute"} />
                {lang === "he" ? "קול" : "Voice"}
              </button>
            ) : null}
            {onSkip ? (
              <button type="button" className="r58-plain" onClick={onSkip}>
                <R58Icon name="skip" />
                {lang === "he" ? "דילוג" : "Skip"}
              </button>
            ) : null}
            <button
              type="button"
              className="r58-plain"
              data-testid="walk-end"
              onClick={() => {
                if (onEndAsk) {
                  onEndAsk();
                  return;
                }
                if (confirmEnd) {
                  setConfirmEnd(false);
                  onEndWalk();
                } else {
                  setConfirmEnd(true);
                }
              }}
            >
              <R58Icon name="end" />
              {confirmEnd && !onEndAsk ? t.endConfirm : t.endWalk}
            </button>
          </div>
        ) : null}
        {/* The route line is openrouteservice's: its credit is always on screen, here rather than on the map's edge. */}
        <MapCredits extra={creditExtras} />
        {sheetState === "half" || sheetState === "full" ? (
          <>
            {half}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onDetails} className="tk-btn tk-btn-secondary min-h-[44px]">
                {t.details}
              </button>
              {onExplore ? (
                <button type="button" onClick={onExplore} className="tk-btn tk-btn-secondary min-h-[44px]">
                  {t.explore}
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </WalkSheet>
      {chatOpen && typeof chat === "function" ? (
        <WalkChatScreen lang={lang} title={nextStop ? `${t.nextStop}: ${nextStop.name}` : ""} backLabel={t.backToMap} onClose={() => setChatOpen(false)}>
          {chat({ open: true, setOpen: setChatOpen, fill: true, draft: chatDraft })}
        </WalkChatScreen>
      ) : null}
    </div>
  );
}
