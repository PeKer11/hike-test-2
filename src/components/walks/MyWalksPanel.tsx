"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import { Accessory } from "@/components/ui/Accessory";
import { EmptyState } from "@/components/ui/EmptyState";
import { BTN, BTN_ALT_SM, BTN_SOFT, LINK, PANEL, PANEL_TITLE, ROW, chipCell } from "@/components/ui/panel-style";
import { socialProfilesEnabled } from "@/lib/social/flag";
import { listMyWalksOrThrow, type SavedWalk } from "@/lib/walks/saved-walks";
import { deleteWalk, displayWalkTitle, updateWalk, withWalkClient } from "@/lib/walks/walk-history";
import { RouteSketch } from "@/components/walks/RouteSketch";
import { WalkCard } from "@/components/walks/WalkCard";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";
import { routeOf } from "@/lib/walks/walk-again";
import { locateOnce } from "@/lib/geo/here";
import { requestVariant } from "@/lib/walks/variant-client";
import { fetchWalksWithRuns, type WalkWithRuns } from "@/lib/walks/walk-runs";

interface MyWalksPanelProps {
  isSignedIn: boolean;
  /** Bumped by the planner when a walk was saved or changed, to reload the list. */
  refreshKey: number;
  onWalkAgain: (walk: SavedWalk) => void;
  /** Open the walk's stops as a new draft in the planner (saving it makes a new walk). */
  onEditAsNew?: (walk: SavedWalk) => void;
  /** The walk currently drawn on the map from this list, and the toggle that draws or clears it (null clears). */
  previewId?: string | null;
  onShowOnMap?: (walk: SavedWalk | null) => void;
  /** Detail page: draw the walk on the map AND go to the map screen. Without it, the detail page only toggles the drawing. */
  onOpenOnMap?: (walk: SavedWalk) => void;
  /** Walks screen: show only the walked ones (history) or the saved and draft ones. Without it, the old All / Drafts filter. */
  segment?: WalksSegment;
  lang?: "he" | "en";
  /** The empty state's button (Walks screen). */
  onNewRoute?: () => void;
  /** Tells the Walks screen whether this list has no walks, so it shows the + in the header only when there are some. */
  onEmptyChange?: (empty: boolean) => void;
}

export type WalksSegment = "history" | "saved";

/** History: walked at least once or completed. Saved: bookmarked, plus drafts (planned, never walked). */
export function filterBySegment(items: WalkWithRuns[], segment: WalksSegment): WalkWithRuns[] {
  return items.filter((i) => (segment === "history" ? i.walk.status === "completed" || i.runCount > 0 : !(i.walk.status === "completed" || i.runCount > 0) && (i.walk.status === "saved" || i.isDraft)));
}

const CHIP: Record<SavedWalk["status"], string> = {
  planned: "bg-tk-well text-tk-sage ring-1 ring-tk-line",
  saved: "bg-tk-send/15 text-tk-check",
  completed: "bg-tk-ink/10 text-tk-ink",
};

export function MyWalksPanel({ isSignedIn, refreshKey, onWalkAgain, onEditAsNew, previewId = null, onShowOnMap, onOpenOnMap, segment, lang = "en", onNewRoute, onEmptyChange }: MyWalksPanelProps) {
  const units = useUnits();
  const [items, setItems] = useState<WalkWithRuns[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<"all" | "drafts" | "walked">("all");
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  // Variants: which walk's menu is open, whether one is being made, what to tell the walker, and which parents are expanded.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [shorterFor, setShorterFor] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const list = await withWalkClient((c, uid) => listMyWalksOrThrow(c, uid));
    const grouped = list ? await fetchWalksWithRuns(list) : null;
    setFailed(!grouped);
    setItems(grouped ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isSignedIn) void load();
  }, [isSignedIn, refreshKey, load]);

  const emptyRef = useRef(false);
  useEffect(() => {
    onEmptyChange?.(emptyRef.current);
  }, [items, loading, failed, segment, filter, onEmptyChange]);

  if (!isSignedIn) return null;

  const toggleVisibility = async (w: SavedWalk) => {
    const next = w.visibility === "private" ? "friends" : "private";
    if (await updateWalk(w.id, { visibility: next })) {
      setItems((cur) => cur.map((x) => (x.walk.id === w.id ? { ...x, walk: { ...x.walk, visibility: next } } : x)));
    }
  };

  // "Hide from my profile" (migration A column; a no-op that reports nothing until it exists).
  const toggleHidden = async (w: SavedWalk) => {
    const next = !hiddenIds.has(w.id);
    if (await updateWalk(w.id, { hiddenFromProfile: next })) {
      setHiddenIds((cur) => {
        const s = new Set(cur);
        if (next) s.add(w.id);
        else s.delete(w.id);
        return s;
      });
    }
  };

  const remove = async (w: SavedWalk) => {
    if (await deleteWalk(w.id)) {
      if (previewId === w.id) onShowOnMap?.(null);
      setDetailId(null);
      setItems((cur) => cur.filter((x) => x.walk.id !== w.id));
    }
  };

  const makeVariant = async (w: SavedWalk, request: Parameters<typeof requestVariant>[1]) => {
    setMenuFor(null);
    setShorterFor(null);
    setMaking(true);
    setNotice(null);
    const answer = await requestVariant(w.id, request);
    setMaking(false);
    if (!answer.ok) {
      setNotice(answer.needsAi ? (lang === "he" ? "קצר מדי. בקשו מהעוזר הליכה חדשה." : "That is too short to get by dropping stops: ask the assistant for a new shorter walk.") : answer.error);
      return;
    }
    setNotice(lang === "he" ? `נשמר "${answer.walk.title}".` : `Saved "${answer.walk.title}".`);
    await load();
    setExpanded((cur) => new Set(cur).add(w.id));
  };

  const fromHere = async (w: SavedWalk) => {
    setMenuFor(null);
    const here = await locateOnce(6000);
    if (!here) {
      setNotice(lang === "he" ? "אפשרו מיקום כדי להתחיל מכאן." : "Allow your location to start the walk from here.");
      return;
    }
    await makeVariant(w, { kind: "start_here", at: here });
  };

  // A variant sits under the walk it came from; one whose parent is not in the list stands alone.
  const ids = new Set(items.map((i) => i.walk.id));
  const variantsOf = (id: string) => items.filter((i) => i.walk.parentWalkId === id);
  const isNested = (i: WalkWithRuns) => Boolean(i.walk.parentWalkId && ids.has(i.walk.parentWalkId));
  const base = segment ? filterBySegment(items, segment) : filter === "drafts" ? items.filter((i) => i.isDraft) : filter === "walked" ? filterBySegment(items, "history") : items;
  // A variant nests under its parent only when the parent is in this list too; otherwise it stands alone.
  const baseIds = new Set(base.map((i) => i.walk.id));
  const shown = base.filter((i) => (segment !== undefined ? !(i.walk.parentWalkId && baseIds.has(i.walk.parentWalkId)) : !isNested(i) || filter !== "all"));
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(lang === "he" ? "he-IL" : "en", { month: "short", day: "numeric" });
  // The list rows speak the walker's language; the detail page below is still English.
  const L =
    lang === "he"
      ? { again: "צא", cont: "המשך", start: "צא", draft: "טיוטה", status: { planned: "מתוכנן", saved: "שמור", completed: "הושלם" }, min: "דק׳", km: 'ק"מ', last: "הליכה אחרונה", open: "פתיחה", route: "מסלול", walked: "הושלם", stops: "תחנות" }
      : { again: "Walk", cont: "Continue", start: "Walk", draft: "draft", status: { planned: "planned", saved: "saved", completed: "completed" }, min: "min", km: "km", last: "Last walked", open: "Open", route: "Route of", walked: "Walked", stops: "stops" };

  // The main button says what it will do: continue an interrupted walk, start one never walked, or walk a finished one again.
  // All three go through onWalkAgain, whose chooser already offers "continue from the last stop" when a run ended early.
  // In a list row the button is quiet (forest edge); on the detail page it is the one terracotta action.
  const primaryButton = (w: SavedWalk, runs: WalkWithRuns["runs"], runCount: number, quiet = false) => (
    <button
      type="button"
      onClick={() => onWalkAgain(w)}
      className={quiet ? BTN_ALT_SM : BTN}
    >
      {w.status === "completed" ? L.again : runs[0]?.lastStopIndex != null ? L.cont : runCount > 0 ? L.again : L.start}
    </button>
  );

  // The list row (round 22): a walk ticket. The picture and the title open the walk; the main button lives on it.
  const card = ({ walk: w, runs, runCount, isDraft }: WalkWithRuns) => (
    <WalkCard
      key={w.id}
      walk={w}
      lang={lang}
      units={units}
      actionLabel={w.status === "completed" ? L.again : runs[0]?.lastStopIndex != null ? L.cont : runCount > 0 ? L.again : L.start}
      onAction={() => onWalkAgain(w)}
      walked={runCount > 0 ? `${L.walked} ${fmt(runs[0].startedAt)}` : w.stops.length === 0 && isDraft ? L.draft : null}
      progress={w.status !== "completed" && runs[0]?.lastStopIndex != null && w.stops.length > 0 ? (runs[0].lastStopIndex + 1) / w.stops.length : 0}
      onOpen={() => (onOpenOnMap ? onOpenOnMap(w) : setDetailId(w.id))}
      openLabel={`${L.open} ${displayWalkTitle(w, lang)}`}
    />
  );

  // Inside one walk: the whole route, every stop in order, the numbers, and every action.
  const detailView = ({ walk: w, runs, runCount, isDraft }: WalkWithRuns) => (
    <section className={`${PANEL} space-y-3`}>
      <button type="button" onClick={() => setDetailId(null)} className={LINK}>
        ‹ Back
      </button>
      <div className="flex items-center justify-between gap-2">
        <h2 className={PANEL_TITLE}>{w.title}</h2>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[13px] ${CHIP[w.status]}`}>{isDraft ? "draft" : w.status}</span>
      </div>
      <p className="text-[13px] text-tk-sage">
        {runCount > 0 ? `${L.last} ${fmt(runs[0].startedAt)} · ${runCount}×` : fmt(w.createdAt)}
        {w.totalMin !== null && ` · ${w.totalMin} min`}
        {w.distanceM !== null && ` · ${convertKm(w.distanceM / 1000, units).toFixed(1)} ${distanceUnitLabel("en", units)}`}
      </p>
      <RouteSketch route={routeOf(w)} label={`Route of ${w.title}`} className="h-[160px] w-full" />
      {w.stops.length > 0 && (
        <ol aria-label="Stops" className="space-y-1 text-tk-body">
          {w.stops.map((s, i) => (
            <li key={`${i}-${s.name}`} className="flex gap-2">
              <span className="w-5 shrink-0 text-tk-sage">{i + 1}.</span>
              <span>{s.name}</span>
            </li>
          ))}
        </ol>
      )}
      {making && <p role="status" className="text-[13px] text-tk-sage">{lang === "he" ? "מכינים גרסה…" : "Making that version…"}</p>}
      {notice && <p role="status" className="text-[13px] text-tk-body">{notice}</p>}
      <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2 pt-1">
      {primaryButton(w, runs, runCount)}
      <button type="button" aria-expanded={menuFor === w.id} disabled={making} onClick={() => setMenuFor(menuFor === w.id ? null : w.id)} className={BTN_SOFT}>
        Version ▾
      </button>
      {variantsOf(w.id).length > 0 && (
        <button
          type="button"
          aria-expanded={expanded.has(w.id)}
          onClick={() => setExpanded((cur) => { const next = new Set(cur); if (!next.delete(w.id)) next.add(w.id); return next; })}
          className={BTN_SOFT}
        >
          {variantsOf(w.id).length} {variantsOf(w.id).length === 1 ? "version" : "versions"}
        </button>
      )}
      {onShowOnMap && w.stops.length > 0 && (
        <button type="button" aria-pressed={previewId === w.id} onClick={() => (onOpenOnMap && previewId !== w.id ? onOpenOnMap(w) : onShowOnMap(previewId === w.id ? null : w))} className={BTN_SOFT}>
          {previewId === w.id ? (lang === "he" ? "הסתרה מהמפה" : "Hide from map") : lang === "he" ? "הצגה במפה" : "Show on map"}
        </button>
      )}
      {runCount > 1 && (
        <button type="button" onClick={() => setOpen(open === w.id ? null : w.id)} className={BTN_SOFT}>
          {open === w.id ? (lang === "he" ? "הסתרת הליכות" : "Hide runs") : lang === "he" ? "הליכות קודמות" : "Earlier runs"}
        </button>
      )}
      <button type="button" onClick={() => void toggleVisibility(w)} className={BTN_SOFT}>
        {w.visibility === "friends" ? (lang === "he" ? "משותף עם חברים" : "Shared with friends") : lang === "he" ? "פרטי" : "Private"}
      </button>
      {socialProfilesEnabled() && w.status === "completed" && (
        <button type="button" aria-pressed={hiddenIds.has(w.id)} onClick={() => void toggleHidden(w)} className={BTN_SOFT}>
          {hiddenIds.has(w.id) ? (lang === "he" ? "מוסתר מהפרופיל" : "Hidden from profile") : (lang === "he" ? "הסתרה מהפרופיל" : "Hide from profile")}
        </button>
      )}
      <button type="button" onClick={() => void remove(w)} className={`${LINK} ml-auto text-tk-sage hover:text-tk-check`}>
        Delete
      </button>
    </div>
    {menuFor === w.id && (
      <div role="menu" aria-label="Make a version" className="space-y-1 border-t border-tk-line pt-1.5">
        <button role="menuitem" type="button" onClick={() => void makeVariant(w, { kind: "reverse" })} className={BTN_SOFT}>
          Reverse direction
        </button>
        <button role="menuitem" type="button" aria-expanded={shorterFor === w.id} onClick={() => setShorterFor(shorterFor === w.id ? null : w.id)} className={BTN_SOFT}>
          Shorter ›
        </button>
        {shorterFor === w.id && (
          <div role="group" aria-label="Target minutes" className="flex gap-2 pl-2">
            {[30, 45, 60].map((m) => (
              <button key={m} type="button" onClick={() => void makeVariant(w, { kind: "shorter", minutes: m })} className={BTN_SOFT}>
                {m} {lang === "he" ? "דק׳" : "min"}
              </button>
            ))}
          </div>
        )}
        <button role="menuitem" type="button" onClick={() => void fromHere(w)} className={BTN_SOFT}>
          From here
        </button>
        {onEditAsNew && (
          <button role="menuitem" type="button" onClick={() => { setMenuFor(null); onEditAsNew(w); }} className={BTN_SOFT}>
            Edit as new
          </button>
        )}
      </div>
    )}
    {open === w.id && (
      <ul aria-label="Earlier runs" className="space-y-0.5 border-t border-tk-line pt-1.5 text-[13px] text-tk-sage">
        {runs.map((r) => (
          <li key={r.id}>
            {fmt(r.startedAt)}
            {r.minutes !== null && ` · ${r.minutes} min`}
            {r.distanceM !== null && ` · ${convertKm(r.distanceM / 1000, units).toFixed(1)} ${distanceUnitLabel("en", units)}`}
          </li>
        ))}
      </ul>
    )}
      </div>
      {variantsOf(w.id).length > 0 && expanded.has(w.id) ? (
        <ul aria-label={`Versions of ${w.title}`} className="space-y-2.5">
          {variantsOf(w.id).map((v) => card(v))}
        </ul>
      ) : null}
    </section>
  );

  emptyRef.current = !loading && !failed && shown.length === 0;
  const detailItem = detailId ? items.find((i) => i.walk.id === detailId) : undefined;
  if (detailItem) return detailView(detailItem);

  return (
    <section className={`${PANEL} space-y-3`}>
      {segment ? null : (
      <div>
        <h2 className={PANEL_TITLE}>{lang === "he" ? "ההליכות שלי" : "My walks"}{loading ? "" : ` (${items.length})`}</h2>
      </div>
      )}
      <div role="group" aria-label="Filter walks" className={segment !== undefined ? "hidden" : "flex gap-2 text-[13px]"}>
        {(["walked", "all", "drafts"] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={chipCell(filter === f)}>
            {f === "walked" ? (lang === "he" ? "הלכתי" : "Walked") : f === "all" ? (lang === "he" ? "הכול" : "All") : lang === "he" ? "טיוטות" : "Drafts"}
          </button>
        ))}
      </div>
      {(
        <>
          {loading && <p className="text-[13px] text-tk-sage">{lang === "he" ? "טוען…" : "Loading…"}</p>}
          {making && <p role="status" className="text-[13px] text-tk-sage">{lang === "he" ? "מכינים גרסה…" : "Making that version…"}</p>}
          {notice && <p role="status" className="text-[13px] text-tk-body">{notice}</p>}
          {!loading && failed && <EmptyState image="load-error.png" title={lang === "he" ? "לא הצלחנו לטעון" : "Couldn't load your walks"} hint={lang === "he" ? undefined : "Check your connection and reopen this tab."} />}
          {!loading && !failed && shown.length === 0 && segment ? (
            <div className="r36-none">
              <b>{lang === "he" ? (segment === "saved" ? "עוד אין הליכות שמורות" : "עוד אין הליכות") : segment === "saved" ? "No saved walks yet" : "No walks yet"}</b>
              {onNewRoute ? (
                <button type="button" onClick={onNewRoute} className="tk-start-pill">
                  {lang === "he" ? "מסלול חדש" : "New route"}
                  <svg aria-hidden width="22" height="12" viewBox="0 0 22 12" className="ltr:-scale-x-100"><path d="M21 6H2M7 1 2 6l5 5" /></svg>
                </button>
              ) : null}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="r35-art r36-art" src="/images/traike/band-walks-final.svg" alt="" aria-hidden />
            </div>
          ) : null}
          {!loading && !failed && shown.length === 0 && !segment && (
            <>
              <EmptyState
                image="empty-walks.png"
                title={lang === "he" ? (segment === "saved" ? "עוד אין הליכות שמורות" : filter === "walked" ? "עוד לא הלכתי" : "עוד אין הליכות") : filter === "drafts" ? "No drafts" : filter === "walked" ? "No walked walks yet" : segment === "saved" ? "No saved walks yet" : "No walks yet"}
                hint={segment || lang === "he" ? undefined : "Build one and it shows up here."}
              />
              {segment && onNewRoute ? (
                <div className="flex justify-center pb-2">
                  <button type="button" onClick={onNewRoute} className={BTN}>
                    {lang === "he" ? "מסלול חדש" : "New route"}
                  </button>
                </div>
              ) : null}
            </>
          )}
          {/* The Walks screen is a full-width page from md up, so its rows are two columns there; the old side panel (no segment) stays one. */}
          <ul aria-label="My walks" className={`tk-wcards${segment !== undefined ? " md:grid md:grid-cols-2 md:gap-x-6 lg:gap-x-10" : ""}`}>
            {shown.map((item) => card(item))}
          </ul>
        </>
      )}
    </section>
  );
}
