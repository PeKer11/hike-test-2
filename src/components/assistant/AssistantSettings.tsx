"use client";

import { useCallback, useEffect, useState } from "react";

import { ASSISTANT_DEFAULTS_STORAGE_KEY, type AssistantDefaults, type TasteLevel } from "@/lib/assistant/defaults";
import { comfortCopy } from "@/lib/walk/comfort-copy";
import { FOCUS_TYPES, focusName, type FocusType } from "@/lib/assistant/focus";
import type { RememberedFocus } from "./useFocusMemory";
import { chipCell } from "@/components/ui/panel-style";

const STORAGE_KEY = ASSISTANT_DEFAULTS_STORAGE_KEY;

export type AssistantLang = "en" | "he";

export const PACE_PRESETS: Array<{ label: string; value: number }> = [
  { label: "Very slow", value: 25 },
  { label: "Slow", value: 20 },
  { label: "Normal", value: 15 },
  { label: "Brisk", value: 12 },
  { label: "Fast", value: 10 },
];

const PACE_HE: Record<number, string> = { 25: "איטי מאוד", 20: "איטי", 15: "רגיל", 12: "מהיר", 10: "מהיר מאוד" };

/**
 * A pace preset's name, with its value when asked. The pace is shown in ONE unit everywhere (minutes per kilometre, the
 * unit it is stored and typed in); a speed in km/h only ever describes how fast someone is moving right now.
 */
export function paceLabel(p: { label: string; value: number }, lang: AssistantLang, withValue: boolean): string {
  const name = lang === "he" ? (PACE_HE[p.value] ?? p.label) : p.label;
  return withValue ? `${name} (${p.value} ${lang === "he" ? "דק׳/ק״מ" : "min/km"})` : name;
}

export const MODEL_COPY = {
  en: {
    title: "Model",
    models: { regular: "Regular", advanced: "Advanced" },
    advancedNote: "Smarter, slower, uses your daily allowance 2x as fast",
    depthTitle: "Thinking",
    depths: { auto: "Auto", fast: "Fast", deep: "Deep", deepest: "Deepest" },
  },
  he: {
    title: "מודל",
    models: { regular: "רגיל", advanced: "מתקדם" },
    advancedNote: "חכם יותר, איטי יותר, צורך את המכסה היומית פי 2",
    depthTitle: "עומק חשיבה",
    depths: { auto: "אוטומטי", fast: "מהיר", deep: "מעמיק", deepest: "מעמיק מאוד" },
  },
} as const;

export const KINDS: Array<{ key: string; label: string; he: string }> = [
  { key: "landmark", label: "Landmarks", he: "אתרים" },
  { key: "museum", label: "Museums", he: "מוזיאונים" },
  { key: "park", label: "Parks", he: "פארקים" },
  { key: "food", label: "Food & Cafes", he: "אוכל ובתי קפה" },
  { key: "viewpoint", label: "Viewpoints", he: "תצפיות" },
  { key: "religious", label: "Religious sites", he: "אתרים דתיים" },
  { key: "nature", label: "Nature", he: "טבע" },
  { key: "entertainment", label: "Entertainment", he: "בילוי" },
  { key: "shopping", label: "Shopping", he: "קניות" },
];

export const COPY = {
  en: { hint: "Used when you do not say otherwise. Leave a box empty for no limit.", noLimit: "No limit", pace: "Walking pace", notSure: "Not sure", like: "What I like (for “surprise me”)", less: "Less", normal: "Normal", more: "More", soft: "A soft lean, not a filter: I still mix in other kinds and learn from the walks you take." },
  he: { hint: "בשימוש כשלא אומרים אחרת. תיבה ריקה היא ללא הגבלה.", noLimit: "ללא הגבלה", pace: "קצב הליכה", notSure: "לא בטוח", like: "מה אני אוהב (ל״הפתיעו אותי״)", less: "פחות", normal: "רגיל", more: "יותר", soft: "נטייה עדינה, לא מסנן: אני עדיין משלב סוגים אחרים ולומד מההליכות שלכם." },
} as const;

/** Standing answers kept in this browser; the chat sends them with every message. */
export function useAssistantDefaults() {
  const [defaults, setDefaultsState] = useState<AssistantDefaults>({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setDefaultsState(JSON.parse(raw) as AssistantDefaults);
    } catch {
      // Private mode or blocked storage: start from nothing set.
    }
  }, []);

  const setDefaults = useCallback((patch: Partial<AssistantDefaults>) => {
    setDefaultsState((current) => {
      const next = { ...current, ...patch };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Not saved; still applies for this visit.
      }
      return next;
    });
  }, []);

  return { defaults, setDefaults };
}

type NumericKey = "timeMinutes" | "radiusKm" | "endDistanceKm" | "maxWalkKm";

const NUMBER_ROWS: Array<{ key: NumericKey; label: string; he: string; unit: "min" | "km" }> = [
  { key: "timeMinutes", label: "Time available", he: "זמן פנוי", unit: "min" },
  { key: "radiusKm", label: "Search radius from you", he: "רדיוס חיפוש ממך", unit: "km" },
  { key: "endDistanceKm", label: "End at most this far from the start", he: "לסיים עד מרחק זה מההתחלה", unit: "km" },
  { key: "maxWalkKm", label: "Max walking distance", he: "מרחק הליכה מרבי", unit: "km" },
];
const UNIT_HE = { min: "דק׳", km: "ק״מ" } as const;

const FOCUS_COPY = {
  en: {
    title: "My attraction types",
    strict: "Only these types (absolute)",
    hint: "Off: at least 2 of every 3 stops are of your types. On: only your types; if there are not enough, a shorter walk.",
    gems: "Hidden gems, by our own test: places people love that are less known.",
    forget: "Forget my choice",
    failed: "Not saved. Try again.",
  },
  he: {
    title: "סוגי האטרקציות שלי",
    strict: "רק הסוגים האלה (מוחלט)",
    hint: "כבוי: לפחות 2 מכל 3 עצירות מהסוגים שלך. דלוק: רק מהסוגים שלך; אם אין מספיק, מסלול קצר יותר.",
    gems: "פינות נסתרות: לפי המבחן שלנו, מקומות אהובים ופחות מוכרים.",
    forget: "לשכוח את הבחירה",
    failed: "לא נשמר. נסו שוב.",
  },
} as const;

/** The remembered attraction types, kept in the account (unlike the rest of these preferences). */
export function FocusBlock({ focus, onSave, lang }: { focus: RememberedFocus; onSave: (change: { types?: FocusType[]; strict?: boolean }) => Promise<boolean>; lang: AssistantLang }) {
  const t = FOCUS_COPY[lang];
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (change: { types?: FocusType[]; strict?: boolean }) => {
    setBusy(true);
    setFailed(!(await onSave(change)));
    setBusy(false);
  };
  const toggle = (type: FocusType) => save({ types: focus.types.includes(type) ? focus.types.filter((x) => x !== type) : [...focus.types, type] });
  return (
    <div data-testid="focus-settings" className="space-y-1.5 border-b border-charcoal/10 pb-3">
      <p className="text-xs font-medium text-charcoal/80">{t.title}</p>
      <div className="flex flex-wrap gap-1">
        {FOCUS_TYPES.map((type) => (
          <button key={type} type="button" disabled={busy} aria-pressed={focus.types.includes(type)} className={chip(focus.types.includes(type))} onClick={() => void toggle(type)}>
            {focusName(type, lang === "he")}
          </button>
        ))}
      </div>
      <label className="flex min-h-9 items-center justify-between gap-2 text-xs font-medium text-charcoal/80">
        <span>{t.strict}</span>
        <input type="checkbox" role="switch" disabled={busy} checked={focus.strict} onChange={(e) => void save({ strict: e.target.checked })} className="h-5 w-5 shrink-0 accent-terra" />
      </label>
      <p className="text-xs text-charcoal/50">{t.hint}</p>
      {focus.types.includes("hidden_gems") ? <p className="text-xs text-charcoal/50">{t.gems}</p> : null}
      {focus.types.length ? (
        <button type="button" disabled={busy} onClick={() => void save({ types: [] })} className="min-h-9 text-xs font-semibold text-terra underline">
          {t.forget}
        </button>
      ) : null}
      {failed ? <p role="alert" className="text-xs text-red-700">{t.failed}</p> : null}
    </div>
  );
}

function chip(active: boolean): string {
  return chipCell(active);
}

/** "Model: Regular, Auto": the current choice, for the button by the message box. */
export function modelChoiceLabel(defaults: AssistantDefaults, lang: AssistantLang = "en"): string {
  const c = MODEL_COPY[lang];
  return `${c.title}: ${c.models[defaults.model ?? "regular"]}, ${c.depths[defaults.depth ?? "auto"]}`;
}

/** The model and thinking-depth chips (signed-in walkers only). */
export function ModelChoice({
  defaults,
  onChange,
  lang = "en",
  className = "",
}: {
  defaults: AssistantDefaults;
  onChange: (patch: Partial<AssistantDefaults>) => void;
  lang?: AssistantLang;
  className?: string;
}) {
  return (
    <div data-testid="model-settings" className={`space-y-1.5 ${className}`}>
      <p className="text-xs font-medium text-charcoal/80">{MODEL_COPY[lang].title}</p>
      <div className="flex flex-wrap items-center gap-1">
        {(["regular", "advanced"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={(defaults.model ?? "regular") === m} className={chip((defaults.model ?? "regular") === m)} onClick={() => onChange({ model: m })}>
            {MODEL_COPY[lang].models[m]}
          </button>
        ))}
      </div>
      {defaults.model === "advanced" ? <p className="text-xs text-charcoal/50">{MODEL_COPY[lang].advancedNote}</p> : null}
      <p className="text-xs font-medium text-charcoal/80">{MODEL_COPY[lang].depthTitle}</p>
      <div className="flex flex-wrap items-center gap-1">
        {(["auto", "fast", "deep", "deepest"] as const).map((d) => (
          <button key={d} type="button" aria-pressed={(defaults.depth ?? "auto") === d} className={chip((defaults.depth ?? "auto") === d)} onClick={() => onChange({ depth: d })}>
            {MODEL_COPY[lang].depths[d]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AssistantSettings({
  defaults,
  onChange,
  lang = "en",
  focus,
  onFocusSave,
  modelChoice = false,
}: {
  defaults: AssistantDefaults;
  onChange: (patch: Partial<AssistantDefaults>) => void;
  lang?: AssistantLang;
  /** The remembered attraction types; absent when the account cannot store them. */
  focus?: RememberedFocus | null;
  onFocusSave?: (change: { types?: FocusType[]; strict?: boolean }) => Promise<boolean>;
  /** Show the model and thinking-depth choices (signed-in walkers only). */
  modelChoice?: boolean;
}) {
  const t = COPY[lang];
  const he = lang === "he";
  const tastes = defaults.tastes ?? {};
  const setTaste = (kind: string, level: TasteLevel | null) => {
    const next = { ...tastes };
    if (level) next[kind] = level;
    else delete next[kind];
    onChange({ tastes: next });
  };

  return (
    <div className="space-y-3 rounded-xl border border-charcoal/10 bg-paper p-3">
      {focus && onFocusSave ? <FocusBlock focus={focus} onSave={onFocusSave} lang={lang} /> : null}
      {modelChoice ? <ModelChoice defaults={defaults} onChange={onChange} lang={lang} className="border-b border-charcoal/10 pb-3" /> : null}
      <p className="text-xs text-charcoal/60">
        {t.hint}
      </p>
      {NUMBER_ROWS.map((row) => (
        <label key={row.key} className="flex items-center justify-between gap-2 text-xs font-medium text-charcoal/80">
          <span>
            {he ? row.he : row.label} ({he ? UNIT_HE[row.unit] : row.unit})
          </span>
          <input
            type="number"
            min={1}
            inputMode="decimal"
            placeholder={t.noLimit}
            value={defaults[row.key] ?? ""}
            onChange={(e) => {
              const n = Number(e.target.value);
              onChange({ [row.key]: n > 0 ? n : undefined });
            }}
            className="w-24 rounded-md border border-charcoal/15 px-2 py-1 text-sm"
          />
        </label>
      ))}

      <div className="space-y-1">
        <p className="text-xs font-medium text-charcoal/80">{t.pace}</p>
        <div className="flex flex-wrap items-center gap-1">
          {PACE_PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              className={chip(defaults.paceMinPerKm === p.value)}
              onClick={() => onChange({ paceMinPerKm: p.value })}
            >
              {paceLabel(p, lang, true)}
            </button>
          ))}
          <button type="button" className={chip(defaults.paceMinPerKm === undefined)} onClick={() => onChange({ paceMinPerKm: undefined })}>
            {t.notSure}
          </button>
        </div>
      </div>

      <div className="space-y-1" data-testid="street-settings">
        <p className="text-xs font-medium text-charcoal/80">{comfortCopy[lang].settingsTitle}</p>
        <div className="flex flex-wrap items-center gap-1">
          {(["shortest", "balanced", "main"] as const).map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={(defaults.streetLevel ?? "balanced") === level}
              className={chip((defaults.streetLevel ?? "balanced") === level)}
              onClick={() => onChange({ streetLevel: level })}
            >
              {comfortCopy[lang].levels[level]}
            </button>
          ))}
        </div>
        <label className="flex min-h-9 items-center justify-between gap-2 text-xs font-medium text-charcoal/80">
          <span>{comfortCopy[lang].nightLit}</span>
          <input type="checkbox" checked={defaults.nightLit ?? true} onChange={(e) => onChange({ nightLit: e.target.checked })} className="h-5 w-5 shrink-0 accent-terra" />
        </label>
      </div>

      <div className="space-y-1">
        <p className="text-xs font-medium text-charcoal/80">{t.like}</p>
        {KINDS.map((k) => (
          <div key={k.key} className="flex items-center justify-between gap-2">
            <span className="text-xs text-charcoal/80">{he ? k.he : k.label}</span>
            <div className="flex gap-1">
              <button type="button" className={chip(tastes[k.key] === "less")} onClick={() => setTaste(k.key, "less")}>
                {t.less}
              </button>
              <button type="button" className={chip(tastes[k.key] === undefined)} onClick={() => setTaste(k.key, null)}>
                {t.normal}
              </button>
              <button type="button" className={chip(tastes[k.key] === "more")} onClick={() => setTaste(k.key, "more")}>
                {t.more}
              </button>
            </div>
          </div>
        ))}
        <p className="text-xs text-charcoal/50">
          {t.soft}
        </p>
      </div>
    </div>
  );
}
