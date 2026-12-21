"use client";

import { useMemo, useState, type ReactNode } from "react";

import { DynamicMap } from "@/components/map";

import { Group, GroupTitle, Line, Meta, Sheet, Stats, Toggle58 } from "@/components/ui/r58";
import { R58Icon } from "@/components/ui/r58-icons";
import { MiniRoute } from "@/components/walks/MiniRoute";
import { walkName } from "@/components/walks/WalkSummary";
import { convertKm, distanceUnitLabel } from "@/lib/utils/geo";
import type { Units } from "@/lib/utils/units";
import { routeOf } from "@/lib/walks/walk-again";
import type { SavedWalk } from "@/lib/walks/saved-walks";
import { displayWalkTitle } from "@/lib/walks/walk-history";
import type { WalkWithRuns } from "@/lib/walks/walk-runs";

/** Centre and zoom that show the whole route in the 220px detail map (about 290 x 160 px kept clear of the pins and the edges). */
function routeView(route: { lat: number; lng: number }[]) {
  let south = 90, north = -90, west = 180, east = -180;
  for (const c of route) {
    south = Math.min(south, c.lat); north = Math.max(north, c.lat);
    west = Math.min(west, c.lng); east = Math.max(east, c.lng);
  }
  const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const lngFrac = Math.max((east - west) / 360, 1e-6);
  const latFrac = Math.max(Math.abs(merc(north) - merc(south)) / (2 * Math.PI), 1e-6);
  const zoom = Math.floor(Math.log2(Math.min(290 / (256 * lngFrac), 160 / (256 * latFrac))));
  return { center: { lat: (south + north) / 2, lng: (west + east) / 2 }, zoom: Math.max(3, Math.min(17, zoom)) };
}

const T = {
  en: {
    back: "Walks", manage: "Manage walk", close: "Close", distance: "Distance", time: "Time", stops: "Stops", km: "km", min: "min",
    save: "Save", saved: "Saved", versions: "Walk versions", runs: "Earlier walks", showMap: "Show on map", hideMap: "Hide from map",
    share: "Share with friends", hide: "Hide from profile", del: "Delete walk", delTitle: "Delete this walk?", delGo: "Delete", keep: "Keep it",
    reverse: "Reverse direction", shorter: "Shorter walk", fromHere: "From here", editNew: "Edit as new", making: "Making that version…",
    none: "No earlier walks yet.", versionsOf: "Versions",
  },
  he: {
    back: "מסלולים", manage: "ניהול המסלול", close: "סגירה", distance: "מרחק", time: "זמן", stops: "תחנות", km: 'ק"מ', min: "דק׳",
    save: "שמירה", saved: "נשמר", versions: "גרסאות המסלול", runs: "הליכות קודמות", showMap: "הצגה במפה", hideMap: "הסתרה מהמפה",
    share: "שיתוף עם חברים", hide: "הסתרה מהפרופיל", del: "מחיקת המסלול", delTitle: "למחוק את ההליכה?", delGo: "מחיקה", keep: "משאירים",
    reverse: "בכיוון ההפוך", shorter: "מסלול קצר יותר", fromHere: "אותו מסלול מכאן", editNew: "עריכה כמסלול חדש", making: "מכינים גרסה…",
    none: "אין עדיין הליכות קודמות.", versionsOf: "גרסאות",
  },
} as const;

type SheetId = "manage" | "versions" | "runs" | "delete" | null;

export interface WalkDetailProps {
  item: WalkWithRuns;
  variants: WalkWithRuns[];
  lang: "he" | "en";
  units: Units;
  /** The main button's words: Walk again / Continue / Start. */
  primaryLabel: string;
  previewId: string | null;
  making: boolean;
  notice: string | null;
  hiddenIds: Set<string>;
  onBack: () => void;
  onPrimary: () => void;
  /** Save / un-save (planned <-> saved). */
  onSave: () => void;
  onShowOnMap?: () => void;
  onToggleShare: () => void;
  onToggleHidden: () => void;
  onDelete: () => void;
  onReverse: () => void;
  onShorter: (minutes: number) => void;
  onFromHere: () => void;
  onEditAsNew?: () => void;
  onOpenVariant: (id: string) => void;
  /** The "hide from profile" toggle exists only where the app shows it today (social profiles on, completed walk). */
  hideAvailable: boolean;
}

/** The walk details page (design `detail`): head, facts, stops, actions, and a manage sheet that holds everything the old Version menu did. */
export function WalkDetailPage(p: WalkDetailProps) {
  const t = T[p.lang];
  const w: SavedWalk = p.item.walk;
  const [sheet, setSheet] = useState<SheetId>(null);
  const [shorterOpen, setShorterOpen] = useState(false);
  const dir = p.lang === "he" ? "rtl" : "ltr";
  const kmUnit = p.units === "miles" ? distanceUnitLabel(p.lang, p.units) : t.km;
  const when = p.item.runCount > 0 && p.item.runs[0] ? p.item.runs[0].startedAt : w.createdAt;
  const date = new Date(when).toLocaleDateString(p.lang === "he" ? "he-IL" : "en", { day: "numeric", month: "long" });
  const close = () => setSheet(null);
  // The same map component the Plan page mounts (no map file touched); a walk with no stored route keeps the sketch.
  const route = useMemo(() => routeOf(w), [w]);
  const view = useMemo(() => (route.length > 1 ? routeView(route) : null), [route]);
  const waypoints = useMemo(
    () => w.stops.filter((st) => Number.isFinite(st.lat) && Number.isFinite(st.lng)).map((st, i) => ({ id: `s${i}`, name: st.name, coordinates: { lat: st.lat, lng: st.lng }, required: false, isStart: false, isEnd: false })),
    [w.stops],
  );
  const row = (icon: Parameters<typeof Line>[0]["icon"], label: ReactNode, onClick: () => void, value?: ReactNode, testId?: string) => (
    <Line icon={icon} label={label} onClick={onClick} value={value} testId={testId} />
  );
  return (
    <div className="r58 r58-detail" dir={dir} data-testid="walk-detail">
      <div className="r58-detailhead">
        <button type="button" className="r58-plain" onClick={p.onBack} data-testid="walk-detail-back">
          <R58Icon name="next" size="sm" className="r58-back" />
          {t.back}
        </button>
        <button type="button" className="r58-round" aria-label={t.manage} title={t.manage} onClick={() => setSheet("manage")} data-testid="walk-detail-manage">
          <R58Icon name="more" />
        </button>
      </div>
      <div className="r58-detailmap" data-testid="walk-detail-map">
        {route.length > 1 && view ? (
          <DynamicMap waypoints={waypoints} routeGeometry={route} center={view.center} zoom={view.zoom} onMapClick={() => undefined} lang={p.lang} />
        ) : (
          <MiniRoute geometry={route} />
        )}
      </div>
      <div className="r58-detailbody">
        <p className="r58-quiet">{date}</p>
        <h1 className="r58-detailtitle"><bdi>{walkName(w, p.lang).name}</bdi></h1>
        <Stats
          items={[
            { label: t.distance, value: w.distanceM !== null ? convertKm(w.distanceM / 1000, p.units).toFixed(1) : "—", unit: w.distanceM !== null ? kmUnit : undefined },
            { label: t.time, value: w.totalMin !== null ? Math.round(w.totalMin) : "—", unit: w.totalMin !== null ? t.min : undefined },
            { label: t.stops, value: w.stops.length },
          ]}
        />
        {w.stops.length > 0 ? (
          <section className="r58-card r58-ticketlist">
            <ol aria-label={t.stops}>
              {w.stops.map((s, i) => (
                <li key={`${i}-${s.name}`} className="r58-livestop">
                  <span className="r58-livedot" aria-hidden />
                  <span className="r58-grow"><bdi>{s.name}</bdi></span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {p.making ? <p role="status" className="r58-quiet">{t.making}</p> : null}
        {p.notice ? <p role="status" className="r58-quiet">{p.notice}</p> : null}
        <div className="r58-detailact">
          {w.status !== "completed" ? (
            <button type="button" className="r58-plain" aria-pressed={w.status === "saved"} onClick={p.onSave}><R58Icon name="save" />{w.status === "saved" ? t.saved : t.save}</button>
          ) : (
            <span className="r58-plain r58-savedtag"><R58Icon name="check" />{t.saved}</span>
          )}
          <button type="button" className="r58-embark" onClick={p.onPrimary} data-testid="walk-detail-primary">
            <span>{p.primaryLabel}</span>
            <R58Icon name="arrow" className="r58-fwd" />
            <b className="sheen44" aria-hidden />
            <b className="flash44 first44" aria-hidden />
            <b className="flash44 last44" aria-hidden />
          </button>
        </div>
        <Group icons className="r58-detailrows">
          {row("layers", t.versions, () => setSheet("versions"), p.variants.length > 0 ? p.variants.length : undefined)}
          {row("history", t.runs, () => setSheet("runs"), p.item.runCount > 0 ? p.item.runCount : undefined)}
        </Group>
      </div>

      <Sheet open={sheet === "manage"} onClose={close} title={t.manage} closeLabel={t.close} dir={dir} testId="walk-manage-sheet">
        <Group icons>
          {p.onShowOnMap && w.stops.length > 0 ? row("map", p.previewId === w.id ? t.hideMap : t.showMap, () => { close(); p.onShowOnMap?.(); }) : null}
          {row("layers", t.versions, () => setSheet("versions"))}
          {row("history", t.runs, () => setSheet("runs"))}
        </Group>
        <Group icons>
          <Line icon="share" label={t.share} tail={<Toggle58 label={t.share} checked={w.visibility === "friends"} onChange={p.onToggleShare} />} />
          {p.hideAvailable ? <Line icon="user" label={t.hide} tail={<Toggle58 label={t.hide} checked={p.hiddenIds.has(w.id)} onChange={p.onToggleHidden} />} /> : null}
        </Group>
        <Group icons>{row("trash", t.del, () => setSheet("delete"), undefined, "walk-delete")}</Group>
      </Sheet>

      <Sheet open={sheet === "versions"} onClose={close} title={t.versions} closeLabel={t.close} dir={dir} testId="walk-versions-sheet">
        <Group icons>
          {row("route", t.reverse, () => { close(); p.onReverse(); })}
          {row("clock", t.shorter, () => setShorterOpen((v) => !v))}
          {shorterOpen ? (
            <div className="r58-line" role="group" aria-label={t.shorter}>
              {[30, 45, 60].map((m) => (
                <button key={m} type="button" className="r58-plain" onClick={() => { close(); p.onShorter(m); }}>{m} {t.min}</button>
              ))}
            </div>
          ) : null}
          {row("locate", t.fromHere, () => { close(); p.onFromHere(); })}
          {p.onEditAsNew ? row("tune", t.editNew, () => { close(); p.onEditAsNew?.(); }) : null}
        </Group>
        {p.variants.length > 0 ? (
          <>
            <GroupTitle>{t.versionsOf}</GroupTitle>
            <Group icons>
              {p.variants.map((v) => (
                <Line key={v.walk.id} icon="walk" label={<bdi>{displayWalkTitle(v.walk, p.lang)}</bdi>} onClick={() => { close(); p.onOpenVariant(v.walk.id); }} />
              ))}
            </Group>
          </>
        ) : null}
      </Sheet>

      <Sheet open={sheet === "runs"} onClose={close} title={t.runs} closeLabel={t.close} dir={dir} testId="walk-runs-sheet">
        {p.item.runs.length === 0 ? (
          <p className="bodyText">{t.none}</p>
        ) : (
          <Group icons>
            {p.item.runs.map((r) => (
              <Line
                key={r.id}
                icon="history"
                label={new Date(r.startedAt).toLocaleDateString(p.lang === "he" ? "he-IL" : "en", { day: "numeric", month: "long" })}
                value={<Meta items={[r.minutes !== null ? `${r.minutes} ${t.min}` : null, r.distanceM !== null ? `${convertKm(r.distanceM / 1000, p.units).toFixed(1)} ${kmUnit}` : null]} />}
              />
            ))}
          </Group>
        )}
      </Sheet>

      <Sheet open={sheet === "delete"} onClose={close} title={t.delTitle} closeLabel={t.close} dir={dir} testId="walk-delete-sheet">
        <button type="button" className="r58-primary" data-testid="walk-delete-confirm" onClick={() => { close(); p.onDelete(); }}>{t.delGo}</button>
        <button type="button" className="r58-plain r58-keepwalking" onClick={close}>{t.keep}</button>
      </Sheet>
    </div>
  );
}
