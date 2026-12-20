"use client";

import { useState } from "react";

import { COPY as ASSIST_COPY, FocusBlock, KINDS, useAssistantDefaults } from "@/components/assistant/AssistantSettings";
import { useFocusMemory } from "@/components/assistant/useFocusMemory";
import { HE } from "@/components/WalkSettingsPanel";
import { RouteTasteSection } from "@/components/RouteTasteSection";
import { Group, GroupTitle, Line, Sheet, Switcher, Toggle58 } from "@/components/ui/r58";
import { R58Icon } from "@/components/ui/r58-icons";
import { clearLocalLearning } from "@/lib/preferences/forget-client";
import { socialEnabled } from "@/lib/social/flag";
import { syncOptIn } from "@/lib/social/client";
import { CALLOUT_LEVELS, MAX_DEVIATION_DISTANCE_M, MIN_DEVIATION_DISTANCE_M, clampDeviationDistance, stopFeedbackOffConfirm, toRouteOrderMode } from "@/lib/types/walk-settings";
import type { DeviationResponseMode, PaceResponseMode, WalkSettings } from "@/lib/types/walk-settings";
import { comfortCopy } from "@/lib/walk/comfort-copy";
import type { FocusType } from "@/lib/assistant/focus";

/**
 * Walk settings as their own page (round 58, design `prefs`): groups of choice rows that open option sheets, number rows and
 * toggles. Every setting the old panel had is here, plus the planning defaults (night-lit, likes, attraction types).
 */
export function PrefsPage({ settings, onChange, lang }: { settings: WalkSettings; onChange: (s: Partial<WalkSettings>) => void; lang: "he" | "en" }) {
  const he = lang === "he";
  const tx = (en: string, hebrew: string) => (he ? hebrew : en);
  const dir = he ? "rtl" : "ltr";
  const [choice, setChoice] = useState<null | { title: string; options: { id: string; label: string }[]; value: string; set: (id: string) => void }>(null);
  const [forget, setForget] = useState<"idle" | "working" | "done" | "failed">("idle");
  const { defaults, setDefaults } = useAssistantDefaults();
  const focusMemory = useFocusMemory();
  const A = ASSIST_COPY[he ? "he" : "en"];
  const tastes = defaults.tastes ?? {};

  const choose = (title: string, options: { id: string; label: string }[], value: string, set: (id: string) => void) => setChoice({ title, options, value, set });
  const ChoiceRow = ({ title, options, value, set, label }: { title: string; options: { id: string; label: string }[]; value: string; set: (id: string) => void; label?: string }) => (
    <Line label={label ?? title} value={options.find((o) => o.id === value)?.label} onClick={() => choose(title, options, value, set)} />
  );
  const toggle = (label: string, checked: boolean, set: (v: boolean) => void, note?: string) => (
    <>
      <Line label={label} tail={<Toggle58 label={label} checked={checked} onChange={set} />} />
      {note ? <p className="r58-quiet r58-prefnote">{note}</p> : null}
    </>
  );
  const numberRow = (label: string, unit: string, value: number, onNumber: (n: number) => void, min: number, max?: number) => (
    <div className="r58-line">
      <label className="grow" htmlFor={`pref-${label}`}>{label}</label>
      <input id={`pref-${label}`} className="r58-field" type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) onNumber(n); }} />
      <span className="r58-quiet">{unit}</span>
    </div>
  );
  // Visible labels follow the design's glossary; the stored values (auto / ask / off) are unchanged.
  const paceOptions: { id: string; label: string }[] = [
    { id: "auto", label: tx("Reroute", "תכנון מחדש") },
    { id: "ask", label: tx("Ask me", "לשאול אותי") },
    { id: "off", label: tx("No change", "ללא שינוי") },
  ];
  const devOptions: { id: string; label: string }[] = [
    { id: "auto", label: tx("Reroute from here", "תכנון מחדש מכאן") },
    { id: "ask", label: tx("Ask me", "לשאול אותי") },
    { id: "off", label: tx("No change", "ללא שינוי") },
  ];
  const paceRows = [
    { key: "slowPaceMode" as const, label: tx("Running late", "כשאני מאחר") },
    { key: "fastPaceMode" as const, label: tx("Ahead of time", "כשאני מקדים") },
  ];
  const intervalSeconds = Math.round(settings.paceCheckIntervalMs / 1000);

  return (
    <div className="r58 r58-prefs" dir={dir} data-testid="prefs-page">
      <h1>{tx("Walk settings", HE.title)}</h1>

      <GroupTitle>{tx("Pace changes", "שינויים בקצב")}</GroupTitle>
      <Group icons={false}>
        {paceRows.map(({ key, label }) => (
          <ChoiceRow key={key} title={label} options={paceOptions} value={settings[key]} set={(id) => onChange({ [key]: id as PaceResponseMode })} />
        ))}
        {numberRow(tx("Check pace every", "בדיקת קצב כל"), tx("sec", "שניות"), intervalSeconds, (n) => onChange({ paceCheckIntervalMs: n * 1000 }), 30)}
      </Group>

      <GroupTitle>{tx("Off route", "סטייה מהמסלול")}</GroupTitle>
      <Group icons={false}>
        {numberRow(tx("Distance off route", "מרחק מהמסלול"), tx("m", "מטרים"), settings.deviationDistanceM, (n) => onChange({ deviationDistanceM: clampDeviationDistance(n) }), MIN_DEVIATION_DISTANCE_M, MAX_DEVIATION_DISTANCE_M)}
        <ChoiceRow title={tx("If I go off route", "תגובה לסטייה")} options={devOptions} value={settings.deviationMode} set={(id) => onChange({ deviationMode: id as DeviationResponseMode })} />
        {settings.deviationMode === "ask" ? toggle(tx("Keep going one way", "ממשיך לכיוון אחד"), settings.continueHeadingOnSilence, (v) => onChange({ continueHeadingOnSilence: v }), settings.continueHeadingOnSilence ? tx("On: a held direction redraws the walk around where I'm going.", HE.silenceOn) : tx("Off: silence leaves the old route alone.", HE.silenceOff)) : null}
        {toggle(tx("Resume automatically after rerouting", "המשך הליכה אוטומטי אחרי עדכון המסלול"), settings.autoResumeAfterRebuild, (v) => onChange({ autoResumeAfterRebuild: v }), settings.autoResumeAfterRebuild ? tx("On: tracking picks up on the new route.", HE.startNewOn) : tx("Off: I wait for Start walk.", HE.startNewOff))}
      </Group>

      <GroupTitle>{tx("Along the way", "בדרך")}</GroupTitle>
      <Group icons={false}>
        <ChoiceRow title={tx("Suggestions", "הצעות בדרך")} options={CALLOUT_LEVELS.map((l) => ({ id: l, label: l === "quiet" ? tx("Fewer", "מעט") : l === "normal" ? tx("Normal", "רגיל") : tx("More", "הרבה") }))} value={settings.calloutLevel} set={(id) => onChange({ calloutLevel: id as WalkSettings["calloutLevel"] })} />
        <ChoiceRow
          title={tx("Stop order", "סדר התחנות")}
          options={[{ id: "ask", label: tx("Ask me", "לשאול אותי") }, { id: "keep", label: tx("Keep order", "לשמור על הסדר") }, { id: "reorder", label: tx("Shortest route", "לקצר את הדרך") }]}
          value={settings.routeOrderMode}
          set={(id) => onChange({ routeOrderMode: toRouteOrderMode(id) })}
        />
        <ChoiceRow
          title={tx("Add a stop", "הוספת תחנה")}
          options={[{ id: "propose", label: tx("Suggest a place", "להציע מקום") }, { id: "ask", label: tx("Ask first", "לשאול מה מתאים") }]}
          value={settings.stopSuggestionMode}
          set={(id) => onChange({ stopSuggestionMode: id === "ask" ? "ask" : "propose" })}
        />
        {toggle(tx("Ask about stops at the end", "משוב על תחנות בסיום"), settings.askStopFeedback, (v) => { if (v || window.confirm(stopFeedbackOffConfirm(he))) onChange({ askStopFeedback: v }); })}
      </Group>

      <GroupTitle>{tx("Planning defaults", "ברירות מחדל לתכנון")}</GroupTitle>
      <Group icons={false}>
        <ChoiceRow
          title={comfortCopy[lang].settingsTitle}
          options={(["shortest", "balanced", "main"] as const).map((l) => ({ id: l, label: comfortCopy[lang].levels[l] }))}
          value={defaults.streetLevel ?? "balanced"}
          set={(id) => setDefaults({ streetLevel: id as "shortest" | "balanced" | "main" })}
        />
        {toggle(comfortCopy[lang].nightLit, defaults.nightLit ?? true, (v) => setDefaults({ nightLit: v }))}
      </Group>
      <GroupTitle>{A.like}</GroupTitle>
      <Group icons={false}>
        {KINDS.map((k) => (
          <Line
            key={k.key}
            label={he ? k.he : k.label}
            tail={
              <Switcher
                label={he ? k.he : k.label}
                value={tastes[k.key] ?? "normal"}
                onChange={(id) => {
                  const next = { ...tastes };
                  if (id === "normal") delete next[k.key];
                  else next[k.key] = id;
                  setDefaults({ tastes: next });
                }}
                items={[{ id: "less", label: A.less }, { id: "normal", label: A.normal }, { id: "more", label: A.more }]}
              />
            }
          />
        ))}
      </Group>
      {focusMemory.memory ? (
        <div className="r58-focusblock">
          <FocusBlock focus={focusMemory.memory} onSave={async (change: { types?: FocusType[]; strict?: boolean }) => !!(await focusMemory.save(change))} lang={lang} />
        </div>
      ) : null}

      <GroupTitle>{tx("Learning", "למידה")}</GroupTitle>
      <Group icons={false}>
        {toggle(tx("Remember my preferences", HE.rememberPrefs), settings.preferenceLearningEnabled, (v) => onChange({ preferenceLearningEnabled: v, learningConsent: v ? "granted" : "declined" }), settings.preferenceLearningEnabled ? tx("On: what you like and how you rate walks shapes the next ones.", HE.rememberOn) : tx("Off: Traike won't learn your preferences.", HE.rememberOff))}
        {toggle(tx("Keep my recent requests", HE.keepRequests), settings.historyPersistenceEnabled, (v) => onChange({ historyPersistenceEnabled: v }), settings.historyPersistenceEnabled ? tx("On: recent requests stay for next time.", HE.keepOn) : tx("Off: requests are forgotten when the tab closes.", HE.keepOff))}
        {socialEnabled()
          ? toggle(tx("Contribute anonymously to community recommendations", HE.communityLabel), settings.socialSharingEnabled, (v) => { onChange({ socialSharingEnabled: v }); void syncOptIn(v); }, settings.socialSharingEnabled ? tx("On: your upvotes can count toward Recommended by walkers.", HE.communityOn) : tx("Off: your upvotes stay yours.", HE.communityOff))
          : null}
      </Group>
      <RouteTasteSection lang={lang} />

      <GroupTitle>{tx("Your data", HE.data)}</GroupTitle>
      <Group icons={false}>
        <Line
          label={tx("Forget everything Traike learned about me", HE.forget)}
          disabled={forget === "working"}
          onClick={() => {
            setForget("working");
            fetch("/api/forget-everything", { method: "DELETE" })
              .then((res) => {
                setForget(res.ok ? "done" : "failed");
                if (res.ok) clearLocalLearning();
                if (res.ok && socialEnabled() && settings.socialSharingEnabled) onChange({ socialSharingEnabled: false });
              })
              .catch(() => setForget("failed"));
          }}
          tail={null}
        />
      </Group>
      {forget === "done" ? <p role="status" className="r58-quiet r58-prefnote">{tx("Done. Your learned data is deleted.", HE.done)}</p> : null}
      {forget === "failed" ? <p role="status" className="r58-quiet r58-prefnote">{tx("Couldn't clear everything. Try again.", HE.failed)}</p> : null}

      <Sheet open={choice !== null} onClose={() => setChoice(null)} title={choice?.title ?? ""} closeLabel={tx("Close", "סגירה")} dir={dir} testId="pref-choice-sheet">
        <Group icons={false}>
          {choice?.options.map((o) => (
            <Line key={o.id} label={o.label} onClick={() => { choice.set(o.id); setChoice(null); }} tail={choice.value === o.id ? <R58Icon name="check" className="r58-accent" /> : <span className="r58-tick" />} />
          ))}
        </Group>
      </Sheet>
    </div>
  );
}
